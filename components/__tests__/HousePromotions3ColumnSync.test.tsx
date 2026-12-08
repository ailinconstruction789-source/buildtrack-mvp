import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import HousePromotionsView from '../HousePromotionsView';

const dbMocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  in: vi.fn(),
  eq: vi.fn(),
  delete: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: dbMocks.from,
  },
}));

describe('HousePromotionsView - 3-Column Sync (Matrix Overview & Single Plot)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.from.mockReturnValue({
      select: dbMocks.select,
      delete: dbMocks.delete,
      insert: dbMocks.insert,
      update: dbMocks.update,
      upsert: dbMocks.upsert,
    });
    dbMocks.select.mockReturnValue({
      in: dbMocks.in,
      eq: dbMocks.eq,
    });
    dbMocks.in.mockResolvedValue({ data: [], error: null });
    dbMocks.eq.mockResolvedValue({ data: [], error: null });
    dbMocks.delete.mockReturnValue({
      eq: dbMocks.eq,
      in: dbMocks.in,
    });
    dbMocks.insert.mockReturnValue({
      select: vi.fn().mockResolvedValue({ data: [], error: null }),
    });
    dbMocks.upsert.mockResolvedValue({ error: null });
  });

  it('shows Main freebies + Secondary discount + Transfer promo status side-by-side in Matrix without blacking out the row', async () => {
    const plots = [
      { id: 'AL6-01', project_name: 'ไอลิน6', house_types: { type_name: 'บ้านเดี่ยว 2 ชั้น', floor_count: 2 } },
      { id: 'AL6-02', project_name: 'ไอลิน6', house_types: { type_name: 'บ้านเดี่ยว 2 ชั้น', floor_count: 2 } },
      { id: 'AL6-03', project_name: 'ไอลิน6', sale_status: 'available', has_customer: false, house_types: { type_name: 'บ้านเดี่ยว 2 ชั้น', floor_count: 2 } },
    ];

    dbMocks.in.mockResolvedValue({
      data: [
        // AL6-01: Took Main freebie + Swapped Secondary for -150,000 + Has Transfer-conditioned Fridge 13.1Q
        {
          id: 'r1',
          plot_id: 'AL6-01',
          category: 'เครื่องใช้ไฟฟ้า',
          item_name: 'แอร์ 12,000 BTU',
          quantity: 1,
          status: 'installed',
        },
        {
          id: 'r2',
          plot_id: 'AL6-01',
          category: 'ส่วนลดโปรโมชั่น',
          item_name: 'ส่วนลดไม่รับ ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านสองชั้น)',
          quantity: 1,
          status: 'installed',
          remarks: 'ลดทันทีวันจอง ฿150,000 บาท',
        },
        {
          id: 'r3',
          plot_id: 'AL6-01',
          category: 'ห้องครัว',
          item_name: 'ตู้เย็น ขนาด 13.1 คิว',
          quantity: 1,
          status: 'pending',
          remarks: 'โปร: โปรโอนหลังอนุมัติ 7 วัน | เงื่อนไข: โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
        },
        // AL6-02: Legacy full-cash row
        {
          id: 'r4',
          plot_id: 'AL6-02',
          category: 'เปลี่ยนเป็นเงินสด',
          item_name: 'ไม่รับของแถม เปลี่ยนเป็นส่วนลดเงินสด',
          quantity: 1,
          status: 'installed',
          remarks: '150000',
        },
      ],
      error: null,
    });

    render(
      <HousePromotionsView
        plots={plots}
        projects={[{ name: 'ไอลิน6' }]}
        currentUserRole="Admin"
      />
    );

    // Matrix hides vacant plot AL6-03 by default, shows AL6-01 & AL6-02
    await waitFor(() => {
      expect(screen.getByText('ส่วนลด & โปรวันโอน')).toBeInTheDocument();
      expect(screen.getByText('🟢 ติดตั้งแล้ว')).toBeInTheDocument();
      expect(screen.getByText('⏳ รอเงื่อนไขโอน')).toBeInTheDocument();
      expect(screen.getByText(/ไม่รับ ชุดเฟอร์นิเจอร์.*-฿150,000/)).toBeInTheDocument();
      expect(screen.getByText(/โปรเงื่อนไขโอน 1 รายการ/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /แปลงเป็น 3 คอลัมน์ \(มีโปรหลัก\)/i })).toBeInTheDocument();
      // Vacant plot AL6-03 is hidden under default filter
      expect(screen.queryByText('AL6-03')).not.toBeInTheDocument();
    });

    // Unhiding empty columns shows "แลกส่วนลด" on furniture columns for AL6-01 (non-clickable in default mode)
    fireEvent.click(screen.getByRole('button', { name: /ซ่อนคอลัมน์ว่าง/i }));
    await waitFor(() => {
      expect(screen.getAllByText('แลกส่วนลด').length).toBeGreaterThan(0);
      expect(screen.queryByText('[ + ] เพิ่ม')).not.toBeInTheDocument();
    });

    // Clicking "แสดงทั้งหมด" reveals vacant plot AL6-03 with clean "—" cells (locked by default)
    fireEvent.click(screen.getByRole('button', { name: /แสดงทั้งหมด/i }));
    await waitFor(() => {
      expect(screen.getByText('AL6-03')).toBeInTheDocument();
      expect(screen.getAllByLabelText('ไม่ได้รับรายการนี้').length).toBeGreaterThan(0);
    });

    // Unlocking table edit mode reveals "[ + ] เพิ่ม" buttons
    fireEvent.click(screen.getByRole('button', { name: /ปลดล็อกแก้ไขตาราง/i }));
    await waitFor(() => {
      expect(screen.getAllByText('[ + ] เพิ่ม').length).toBeGreaterThan(0);
    });
  });

  it('converts a legacy cash plot into 3-column mode (Main freebies + Secondary discount) and saves cleanly', async () => {
    const plot = {
      id: 'AL6-02',
      project_name: 'ไอลิน6',
      house_types: { type_name: 'บ้านเดี่ยว 2 ชั้น', floor_count: 2 },
    };

    dbMocks.in.mockResolvedValue({
      data: [
        {
          id: 'legacy-cash-1',
          plot_id: 'AL6-02',
          category: 'เปลี่ยนเป็นเงินสด',
          item_name: 'ไม่รับของแถม เปลี่ยนเป็นส่วนลดเงินสด',
          quantity: 1,
          status: 'installed',
          remarks: '150000',
        },
      ],
      error: null,
    });

    render(
      <HousePromotionsView
        plots={[plot]}
        selectedPlot={plot}
        projects={[{ name: 'ไอลิน6' }]}
        currentUserRole="Admin"
      />
    );

    // Click 1-click convert button directly from Matrix row
    const convertBtn = await screen.findByRole('button', { name: /แปลงเป็น 3 คอลัมน์ \(มีโปรหลัก\)/i });
    fireEvent.click(convertBtn);

    // Opens Single Plot Step 1 (3-Column Configurator) with Main freebies filled + Secondary set to discount
    await waitFor(() => {
      expect(screen.getByText(/จัดการโปรโมชั่น 3 คอลัมน์ของแปลง AL6-02/)).toBeInTheDocument();
      expect(screen.getByText(/1\. โปรโมชั่นหลัก/)).toBeInTheDocument();
      expect(screen.getByText(/2\. โปรโมชั่นรอง — แลกส่วนลดได้/)).toBeInTheDocument();
    });

    // Save converted 3-column plot
    fireEvent.click(screen.getByRole('button', { name: /บันทึกรายการของแถมแปลงนี้/i }));

    await waitFor(() => {
      // Deletes old legacy full-cash row
      expect(dbMocks.delete).toHaveBeenCalled();
      expect(dbMocks.in).toHaveBeenCalledWith('id', ['legacy-cash-1']);
      // Inserts Main freebies + Secondary discount row (without legacy full cash)
      expect(dbMocks.insert).toHaveBeenCalledTimes(1);
      const inserted = dbMocks.insert.mock.calls[0][0] as any[];
      expect(inserted.some((r) => r.item_name.includes('เตาแก๊ส'))).toBe(true);
      expect(inserted.some((r) => r.category === 'ส่วนลดโปรโมชั่น' && r.item_name.includes('ชุดเฟอร์นิเจอร์'))).toBe(true);
    });
  });
});
