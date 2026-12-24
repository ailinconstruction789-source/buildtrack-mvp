import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildFlatSalesReportDataset,
  buildSalesReportPrintHtml,
  exportSalesReportPdf,
} from '@/lib/sales/salesReportPdfExport';

vi.mock('@/lib/sales/salesReportPdfExport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/sales/salesReportPdfExport')>();
  return {
    ...actual,
    exportSalesReportPdf: vi.fn(actual.exportSalesReportPdf),
  };
});

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: any) => <div>{children}</div>,
  ComposedChart: ({ children }: any) => <div>{children}</div>,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  Legend: () => null,
  Area: () => null,
  Line: () => null,
}));

import SalesReports from '../SalesReports';

describe('SalesReports flat annual PDF export (all units sorted Jan -> Dec)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T02:00:00Z'));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const sampleLeads = [
    {
      id: 't-dec-1',
      name: 'คุณอรรถพล ตาเจริญเมือง',
      project: 'ไอลิน6',
      plot: '12',
      status: 'Transferred',
      bookingDate: '2026-10-05',
      transferredDate: '2026-12-18',
      landAppraisalPrice: 3000000,
      salePrice: 2740000,
    },
    {
      id: 't-jan-1',
      name: 'คุณสมชาย ต้นปี',
      project: 'ไอลิน 4',
      plot: '5',
      status: 'Transferred',
      bookingDate: '2026-01-03',
      transferredDate: '2026-01-20',
      landAppraisalPrice: 3500000,
      salePrice: 3200000,
    },
    {
      id: 't-nov-1',
      name: 'นางสาวธัญรัตน์ มณีรัตน์',
      project: 'ไอลิน6',
      plot: '2',
      status: 'Transferred',
      bookingDate: '2026-08-12',
      transferredDate: '2026-11-06',
      landAppraisalPrice: 4200000,
      salePrice: 4086000,
    },
    {
      id: 't-2025-old',
      name: 'คุณลูกค้าปี2025',
      project: 'ไอลิน 4',
      plot: '99',
      status: 'Transferred',
      bookingDate: '2025-05-01',
      transferredDate: '2025-06-15',
      landAppraisalPrice: 2500000,
      salePrice: 2400000,
    },
  ];

  it('flattens all months of the selected year into one table sorted chronologically from Jan to Dec with month labels', () => {
    const dataset = buildFlatSalesReportDataset({
      kind: 'transfer',
      year: '2026',
      projectName: 'ทุกโครงการ',
      grouped: {
        '2026-12': {
          items: [{ ...sampleLeads[0], actualTransferDate: '2026-12-18' }],
          totalValue: 2740000,
          totalAppraisalValue: 3000000,
          count: 1,
        },
        '2026-01': {
          items: [{ ...sampleLeads[1], actualTransferDate: '2026-01-20' }],
          totalValue: 3200000,
          totalAppraisalValue: 3500000,
          count: 1,
        },
        '2026-11': {
          items: [{ ...sampleLeads[2], actualTransferDate: '2026-11-06' }],
          totalValue: 4086000,
          totalAppraisalValue: 4200000,
          count: 1,
        },
        '2025-06': {
          items: [{ ...sampleLeads[3], actualTransferDate: '2025-06-15' }],
          totalValue: 2400000,
          totalAppraisalValue: 2500000,
          count: 1,
        },
      },
    });

    // Only 2026 rows included (3 units), sorted ascending Jan -> Nov -> Dec
    expect(dataset.totalCount).toBe(3);
    expect(dataset.yearBuddhistLabel).toBe('2569');
    expect(dataset.rows.map(r => r.customerName)).toEqual([
      'คุณสมชาย ต้นปี',
      'นางสาวธัญรัตน์ มณีรัตน์',
      'คุณอรรถพล ตาเจริญเมือง',
    ]);
    expect(dataset.rows.map(r => r.monthLabel)).toEqual([
      'ม.ค. 2569',
      'พ.ย. 2569',
      'ธ.ค. 2569',
    ]);
    expect(dataset.rows.map(r => r.dateLabel)).toEqual([
      '20/1/2569',
      '6/11/2569',
      '18/12/2569',
    ]);
    expect(dataset.totalAppraisalValue).toBe(10700000);
    expect(dataset.totalSaleValue).toBe(10026000);

    const html = buildSalesReportPrintHtml(dataset, new Date('2026-12-24T02:00:00Z'));
    expect(html).toContain('รายงานสรุปยอดโอนกรรมสิทธิ์ ประจำปี 2569');
    expect(html).toContain('เดือนที่โอน');
    expect(html).toContain('ม.ค. 2569');
    expect(html).toContain('พ.ย. 2569');
    expect(html).toContain('ธ.ค. 2569');
    expect(html).not.toContain('คุณลูกค้าปี2025');
    // Verify chronological order inside the single HTML table
    expect(html.indexOf('คุณสมชาย ต้นปี')).toBeLessThan(html.indexOf('นางสาวธัญรัตน์ มณีรัตน์'));
    expect(html.indexOf('นางสาวธัญรัตน์ มณีรัตน์')).toBeLessThan(html.indexOf('คุณอรรถพล ตาเจริญเมือง'));
  });

  it('triggers Export PDF on both สรุปยอดจอง and สรุปยอดโอน tabs with flattened start-of-year sorted rows', () => {
    vi.mocked(exportSalesReportPdf).mockImplementation(() => true);

    render(<SalesReports leads={sampleLeads} projectName="ทุกโครงการ" />);

    // 1. Default tab = สรุปยอดจอง
    fireEvent.click(screen.getByRole('button', { name: /Export PDF/ }));
    expect(exportSalesReportPdf).toHaveBeenCalledTimes(1);
    const bookingCall = vi.mocked(exportSalesReportPdf).mock.calls[0][0];
    expect(bookingCall.kind).toBe('booking');
    expect(bookingCall.year).toBe('2026');
    expect(bookingCall.rows.map(r => r.customerName)).toEqual([
      'คุณสมชาย ต้นปี',
      'นางสาวธัญรัตน์ มณีรัตน์',
      'คุณอรรถพล ตาเจริญเมือง',
    ]);
    expect(bookingCall.rows.map(r => r.monthLabel)).toEqual([
      'ม.ค. 2569',
      'ส.ค. 2569',
      'ต.ค. 2569',
    ]);

    // 2. Switch to สรุปยอดโอน tab and click Export PDF
    fireEvent.click(screen.getByRole('button', { name: /สรุปยอดโอน/ }));
    fireEvent.click(screen.getByRole('button', { name: /Export PDF/ }));
    expect(exportSalesReportPdf).toHaveBeenCalledTimes(2);
    const transferCall = vi.mocked(exportSalesReportPdf).mock.calls[1][0];
    expect(transferCall.kind).toBe('transfer');
    expect(transferCall.year).toBe('2026');
    expect(transferCall.rows.map(r => r.monthLabel)).toEqual([
      'ม.ค. 2569',
      'พ.ย. 2569',
      'ธ.ค. 2569',
    ]);
    expect(transferCall.totalCount).toBe(3);
  });
});
