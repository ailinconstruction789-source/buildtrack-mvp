import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import QCInspectionReportModal from '../QCInspectionReportModal';
import { QCInspection } from '@/types/qc.types';

describe('QCInspectionReportModal Print Layout & Functionality', () => {
  const mockInspection: QCInspection = {
    id: 'insp-rep-1',
    project_name: 'ไอลิน โครงการ 1',
    plot_id: '15',
    task_template_id: 'task-62',
    task_name: 'งานปูหญ้า',
    round_number: 1,
    form_template_id: 'ft-1',
    form_title: 'งานปูหญ้า',
    form_version: 1,
    inspection_method: 'form_v2',
    inspector_name: 'สมชาย โฟร์แมน',
    inspector_role: 'Foreman',
    document_status: 'approved',
    inspection_result: 'passed',
    total_items: 3,
    passed_items: 3,
    failed_items: 0,
    conditional_items: 0,
    na_items: 0,
    answers: [
      {
        id: 'ans-1',
        inspection_id: 'insp-rep-1',
        form_item_id: 'item-1',
        item_code: 'Q01',
        item_text: 'ปูหญ้าเต็มพื้นที่',
        item_type: 'pass_fail_na',
        is_critical: false,
        status: 'passed',
        remarks: 'เรียบร้อยดี'
      }
    ],
    annotations: [],
    photo_urls: ['https://example.com/test-grass.jpg'],
    approved_by: 'วิศวกรวิชัย',
    approved_at: '2026-11-20T10:30:00Z',
    created_at: '2026-11-20T09:00:00Z',
    submitted_at: '2026-11-20T09:30:00Z'
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('does not render when isOpen is false', () => {
    const { container } = render(
      <QCInspectionReportModal
        isOpen={false}
        onClose={vi.fn()}
        inspection={mockInspection}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders printable container with id="printable-qc-report" when open', () => {
    render(
      <QCInspectionReportModal
        isOpen={true}
        onClose={vi.fn()}
        inspection={mockInspection}
        houseTypeName="Aileen Prime"
      />
    );

    const printableDoc = document.getElementById('printable-qc-report');
    expect(printableDoc).not.toBeNull();
    expect(screen.getByText('รายงานผลการตรวจ QC (แบบฟอร์มใหม่)')).toBeDefined();
    expect(screen.getAllByText(/งานปูหญ้า/).length).toBeGreaterThan(0);
    expect(screen.getByText(/15 \(Aileen Prime\)/)).toBeDefined();
    expect(screen.getByText('Q01')).toBeDefined();
    expect(screen.getByText('ปูหญ้าเต็มพื้นที่')).toBeDefined();
  });

  it('triggers window.print when clicking print button', () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    render(
      <QCInspectionReportModal
        isOpen={true}
        onClose={vi.fn()}
        inspection={mockInspection}
      />
    );

    const printButton = screen.getByRole('button', { name: /พิมพ์รายงาน/i });
    expect(printButton).toBeDefined();

    fireEvent.click(printButton);
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});
