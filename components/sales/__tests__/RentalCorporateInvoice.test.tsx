import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildRentalReceiptPrintHtml,
  calculateRentalInvoiceTotals,
  formatInvoiceMoney,
} from '@/lib/sales/rentalInvoiceBilling';
import type { RentalReceiptData } from '@/types/sales';

const { mockContractUpdate, mockRpc, mockBillingUpsert, mockSigUpload, mockSigGetPublicUrl } = vi.hoisted(() => ({
  mockContractUpdate: vi.fn(),
  mockRpc: vi.fn(),
  mockBillingUpsert: vi.fn(),
  mockSigUpload: vi.fn(),
  mockSigGetPublicUrl: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: mockRpc,
    storage: {
      from: vi.fn(() => ({
        upload: mockSigUpload,
        getPublicUrl: mockSigGetPublicUrl,
      })),
    },
    from: vi.fn((table: string) => {
      if (table === 'rental_billing_settings') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: 'default',
                  company_name: 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
                  company_address: '51 ม.1 ต.สันทรายหลวง อ.สันทราย จ.เชียงใหม่',
                  tax_id: '0505560008767',
                  logo_text: 'AL',
                  contact_phone: '0992328295',
                  bank_name: 'ธนาคารกสิกรไทย (KBANK)',
                  bank_account_no: '0211926295',
                  bank_account_name: 'บริษัท สมสมัยพร็อพเพอร์ตี้ จำกัด',
                  bank_branch: '',
                  prepared_by_name: '',
                  prepared_by_signature_url: '',
                },
                error: null,
              }),
            })),
          })),
          upsert: mockBillingUpsert,
        };
      }
      if (table === 'rental_contracts') {
        return {
          update: mockContractUpdate,
        };
      }
      return {
        select: vi.fn(() => Promise.resolve({ data: [], error: null })),
      };
    }),
  },
}));

import RentalReceiptModal from '../RentalReceiptModal';
import { clearRentalBillingSettingsCache } from '@/lib/sales/rentalBillingSettings';

describe('Corporate Rental Invoice (WHT 5% Gross-up, Tenant Address/Tax ID, House No., Uniform Line Items)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    clearRentalBillingSettingsCache();
    mockContractUpdate.mockImplementation(() => ({
      eq: vi.fn(() => ({
        select: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: { id: 'contract-corp-1' }, error: null }),
        })),
      })),
    }));
    mockRpc.mockResolvedValue({ data: null, error: null });
    mockSigUpload.mockResolvedValue({ error: null });
    mockSigGetPublicUrl.mockReturnValue({
      data: { publicUrl: 'https://cdn.example.com/task_images/billing-signatures/sig-1.png' },
    });
    mockBillingUpsert.mockImplementation((payload: Record<string, unknown>) => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({ data: payload, error: null }),
      })),
    }));
  });

  afterEach(() => {
    cleanup();
  });

  it('matches exact Gross-up 5% withholding tax math from both corporate invoice PDFs', () => {
    // PDF 1: โยริว 212/35 -> Net 14,500.00
    const yorio = calculateRentalInvoiceTotals({
      baseRent: 14500,
      withholdingTaxMode: 'gross_up_5',
    });
    expect(yorio.rentDisplay).toBe(15263.16);
    expect(yorio.totalDue).toBe(15263.16);
    expect(yorio.withholdingTaxAmount).toBe(763.16);
    expect(yorio.balance).toBe(14500);
    expect(formatInvoiceMoney(yorio.rentDisplay)).toBe('15,263.16');
    expect(formatInvoiceMoney(yorio.withholdingTaxAmount)).toBe('763.16');
    expect(formatInvoiceMoney(yorio.balance)).toBe('14,500.00');

    // PDF 2: ไอลิน 6 สันพระเนตร 162/6 -> Net 34,000.00
    const ailin6 = calculateRentalInvoiceTotals({
      baseRent: 34000,
      withholdingTaxMode: 'gross_up_5',
    });
    expect(ailin6.rentDisplay).toBe(35789.47);
    expect(ailin6.totalDue).toBe(35789.47);
    expect(ailin6.withholdingTaxAmount).toBe(1789.47);
    expect(ailin6.balance).toBe(34000);

    // Direct 5% deduction mode
    const direct = calculateRentalInvoiceTotals({
      baseRent: 15000,
      withholdingTaxMode: 'deduct_5',
      waterFee: 200,
      discountAmount: 100,
    });
    expect(direct.rentDisplay).toBe(15000);
    expect(direct.totalDue).toBe(15100);
    expect(direct.withholdingTaxAmount).toBe(750);
    expect(direct.balance).toBe(14350);
  });

  it('renders uniform line items for all invoices, displays company phone in header, and saves corporate tenant profile', async () => {
    const onSaved = vi.fn();
    const invoiceData: RentalReceiptData = {
      contractId: 'contract-corp-1',
      receiptNo: 'INV-0002',
      receiptType: 'invoice',
      issueDate: '2026-12-11',
      dueDate: '2027-01-01',
      projectName: 'โยริว',
      plotName: '35',
      tenantName: 'คุณสมชาย (ผู้ติดต่อเดิม)',
      tenantPhone: '02-000-1111',
      periodLabel: 'January 2027',
      programName: 'Rent (เช่า)',
      programCode: 'A',
      rentAmount: 14500,
      totalAmount: 14500,
      paymentMethod: 'transfer',
      paymentStatus: 'Pending',
      agentName: 'ทีมขาย',
    };

    render(
      <RentalReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        data={invoiceData}
        userRole="Admin"
        onBillingProfileSaved={onSaved}
      />
    );

    // Uniform 6 line items always visible even before enabling corporate mode
    expect(screen.getByText('ค่าเช่า / Rent')).toBeInTheDocument();
    expect(screen.getByText('ค่าน้ำ / Water')).toBeInTheDocument();
    expect(screen.getByText('ค่าไฟ / Electricity')).toBeInTheDocument();
    expect(screen.getByText('ค่าใช้จ่ายอื่น / Other')).toBeInTheDocument();
    expect(screen.getByText('ยอดค้างเดิม / Previous balance')).toBeInTheDocument();
    expect(screen.getByText('ส่วนลด / Discount (-)')).toBeInTheDocument();
    expect(screen.getByText(/Remarks \/ หมายเหตุ:/)).toBeInTheDocument();

    // Header company phone loaded from settings
    await waitFor(() => {
      expect(screen.getByText('0992328295')).toBeInTheDocument();
    });

    // Open corporate tenant & WHT 5% editor
    fireEvent.click(screen.getByRole('button', { name: /ข้อมูลผู้เช่า \/ ภาษี 5%/ }));

    // Override individual tenant name with corporate billing name
    fireEvent.change(screen.getByPlaceholderText(/บริษัท อาร์ติแฟค ดีไซน์ กรุ๊ป/), {
      target: { value: 'บริษัท อาร์ติแฟค ดีไซน์ กรุ๊ป(เซรามิกส์) จำกัด' },
    });
    fireEvent.change(screen.getByPlaceholderText(/2044\/28-33/), {
      target: { value: '2044/28-33 ชั้นที่ 2 ถนนเพชรบุรีตัดใหม่ แขวงบางกะปิ เขตห้วยขวาง กรุงเทพมหานคร 10310' },
    });
    fireEvent.change(screen.getByPlaceholderText(/0 1055 65007 06 1/), {
      target: { value: '0 1055 65007 06 1' },
    });
    fireEvent.change(screen.getByPlaceholderText(/212\/35/), {
      target: { value: '212/35' },
    });
    fireEvent.change(screen.getByLabelText('ภาษีหัก ณ ที่จ่าย 5%'), {
      target: { value: 'gross_up_5' },
    });

    // Live calculation & corporate billing name override match INV-0002 exactly
    expect(screen.getByText('บริษัท อาร์ติแฟค ดีไซน์ กรุ๊ป(เซรามิกส์) จำกัด')).toBeInTheDocument();
    expect(screen.getByText('(บริษัท อาร์ติแฟค ดีไซน์ กรุ๊ป(เซรามิกส์) จำกัด)')).toBeInTheDocument();
    expect(screen.getAllByText('฿15,263.16').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('฿763.16')).toBeInTheDocument();
    expect(screen.getAllByText('฿14,500.00').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('0 1055 65007 06 1')).toBeInTheDocument();
    expect(screen.getAllByText(/บ้านเลขที่ 212\/35/).length).toBeGreaterThanOrEqual(1);

    // Save corporate profile to Supabase
    fireEvent.click(screen.getByRole('button', { name: /บันทึกข้อมูลผู้เช่า & ภาษี/ }));

    await waitFor(() => {
      expect(mockContractUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          billing_tenant_name: 'บริษัท อาร์ติแฟค ดีไซน์ กรุ๊ป(เซรามิกส์) จำกัด',
          tenant_address: '2044/28-33 ชั้นที่ 2 ถนนเพชรบุรีตัดใหม่ แขวงบางกะปิ เขตห้วยขวาง กรุงเทพมหานคร 10310',
          tenant_tax_id: '0 1055 65007 06 1',
          house_number: '212/35',
          withholding_tax_mode: 'gross_up_5',
        })
      );
      expect(onSaved).toHaveBeenCalledTimes(1);
    });
  });

  it('hides raw login ID under Prepared By, allows setting prepared-by name and uploading a signature image', async () => {
    const invoiceData: RentalReceiptData = {
      contractId: 'contract-corp-1',
      receiptNo: 'INV-0003',
      receiptType: 'invoice',
      issueDate: '2026-12-25',
      dueDate: '2027-01-01',
      projectName: 'ไอลิน 6 สันพระเนตร',
      plotName: '6',
      tenantName: 'บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด',
      periodLabel: 'January 2027',
      programName: 'Rent (เช่า)',
      programCode: 'A',
      rentAmount: 34000,
      totalAmount: 34000,
      paymentStatus: 'Pending',
      agentName: 'Owner',
    };

    render(
      <RentalReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        data={invoiceData}
        userRole="Owner"
      />
    );

    // Must NOT leak login ID "(Owner)" on the official document; shows blank signature parenthesis instead
    expect(screen.queryByText('(Owner)')).toBeNull();
    expect(screen.getByText('( ........................................ )')).toBeInTheDocument();

    // Open header editor to set prepared-by name & upload signature PNG
    fireEvent.click(screen.getByRole('button', { name: /หัวเอกสาร/ }));

    fireEvent.change(screen.getByPlaceholderText(/นางสาวสมใจ ใจดี/), {
      target: { value: 'นางสาวพรรณราย ฝ่ายการเงิน' },
    });

    const sigInput = screen.getByLabelText('อัปโหลดรูปลายเซ็นต์ผู้จัดทำ') as HTMLInputElement;
    const pngFile = new File(['png-bytes'], 'signature.png', { type: 'image/png' });
    fireEvent.change(sigInput, { target: { files: [pngFile] } });

    await waitFor(() => {
      expect(mockSigUpload).toHaveBeenCalledTimes(1);
      expect(screen.getByAltText('ลายเซ็นต์ผู้จัดทำ')).toHaveAttribute(
        'src',
        'https://cdn.example.com/task_images/billing-signatures/sig-1.png'
      );
    });

    expect(screen.getByText('(นางสาวพรรณราย ฝ่ายการเงิน)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /บันทึกหัวเอกสาร/ }));
    await waitFor(() => {
      expect(mockBillingUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          prepared_by_name: 'นางสาวพรรณราย ฝ่ายการเงิน',
          prepared_by_signature_url: 'https://cdn.example.com/task_images/billing-signatures/sig-1.png',
        }),
        { onConflict: 'id' }
      );
    });
  });

  it('builds a single-page A4 print HTML document with zero browser page margin (no URL/date headers) and includes remarks + signature', () => {
    const calc = calculateRentalInvoiceTotals({
      baseRent: 34000,
      withholdingTaxMode: 'gross_up_5',
    });
    const html = buildRentalReceiptPrintHtml({
      data: {
        contractId: 'contract-corp-2',
        receiptNo: 'INV-202612-P06-M01',
        receiptType: 'invoice',
        issueDate: '2026-12-27',
        dueDate: '2027-01-01',
        projectName: 'ไอลิน6',
        plotName: '6',
        tenantName: 'คุณผู้ติดต่อ',
        periodLabel: 'งวดที่ 1 (ม.ค. 2570)',
        programName: 'Rent (เช่า)',
        programCode: 'A',
        rentAmount: 34000,
        totalAmount: 34000,
        paymentStatus: 'Pending',
      },
      billingSettings: {
        companyName: 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
        companyAddress: '51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่ 50210',
        taxId: '0505560008767',
        logoText: 'AL',
        contactPhone: '0992328295',
        bankName: 'ธนาคารกสิกรไทย (KBANK)',
        bankAccountNo: '0211926295',
        bankAccountName: 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
        bankBranch: 'สาขาสันทราย เชียงใหม่',
        preparedByName: 'ฝ่ายการเงิน',
        preparedBySignatureUrl: 'https://cdn.example.com/sig.png',
      },
      contractProfile: {
        billingTenantName: 'บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด',
        tenantAddress: '310 อาคารไอคอน สแควร์ เชียงใหม่',
        tenantTaxId: '0505567012441',
        houseNumber: '162/6',
        withholdingTaxMode: 'gross_up_5',
        invoiceRemarks: 'ชำระภายในวันที่ 1 ของเดือน',
      },
      calc,
      thaiBaht: 'สามหมื่นสี่พันบาทถ้วน',
    });

    // Zero page margin removes Chrome/Edge header (date/title) and footer (URL/page count)
    expect(html).toContain('size: A4 portrait;');
    expect(html).toContain('margin: 0;');
    expect(html).toContain('บริษัท รีแล็กซ์ แม็กซ์ (ไทยแลนด์) จำกัด');
    expect(html).toContain('฿35,789.47');
    expect(html).toContain('฿1,789.47');
    expect(html).toContain('฿34,000.00');
    expect(html).toContain('ชำระภายในวันที่ 1 ของเดือน');
    expect(html).toContain('https://cdn.example.com/sig.png');
    expect(html).toContain('(ฝ่ายการเงิน)');
  });
});
