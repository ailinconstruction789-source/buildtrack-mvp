import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import CentralLeadBookingModal from '../CentralLeadBookingModal';

const mockPlotData = {
  id: 'AL6-05',
  plot_number: 'AL6-05',
  plot_name: 'แปลง AL6-05',
  project_name: 'ไอลิน6',
  house_type_id: 'ht-2f',
  house_types: { type_name: 'บ้านเดี่ยว 2 ชั้น', floor_count: 2 },
  land_size: 60,
  selling_price: 3000000,
  sale_status: 'ready_for_sale',
};

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn((table: string) => {
      if (table === 'plots') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              or: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: mockPlotData, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'vw_plot_progress') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: { overall_progress: 100 }, error: null }),
            }),
          }),
        };
      }
      if (table === 'task_templates' || table === 'plot_task_schedules' || table === 'plot_task_assignments') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        };
      }
      if (table === 'plot_promotions') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        };
      }
      return {};
    }),
  },
}));

vi.mock('@/lib/sales/plotAvailabilityClient', () => ({
  loadAvailablePlots: vi.fn().mockResolvedValue([
    { id: 'AL6-05', project_name: 'ไอลิน6', plot_name: 'แปลง AL6-05', has_customer: false, sale_status: 'available' },
  ]),
}));

vi.mock('../LeadPicker', () => ({ default: () => null }));

describe('CentralLeadBookingModal - 3-Column Promotions, Fridge Sizes (8.3Q/13.1Q), and 72h Immediate Discount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads active 3-column promotions for Ailin 6 (2F 13.1Q fridge), deducts 72h 50k & secondary 150k immediately, and updates to 8.3Q & 100k when switching to 1F', async () => {
    render(
      <CentralLeadBookingModal
        isOpen={true}
        onClose={vi.fn()}
        customer={{ id: 'lead-1', name: 'คุณลูกค้า ทดสอบ', status: 'Visit' }}
        initialInterest={{ projectName: 'ไอลิน6', plotId: 'AL6-05' }}
        projects={['ไอลิน6', 'ไอลิน 4']}
        salesOwners={[{ userId: 'u1', displayName: 'Sales Bell' }]}
        currentUser={{ userId: 'u1', displayName: 'Sales Bell' }}
      />
    );

    // Wait for plot price & 2-storey detection (13.1 คิว)
    await waitFor(() => {
      expect(screen.getByPlaceholderText('เช่น 2,793,000')).toHaveValue('3,000,000');
      expect(screen.getByText(/ตู้เย็น ขนาด 13\.1 คิว/)).toBeInTheDocument();
    });

    // Toggle 72-hour booking discount -> 3,000,000 - 50,000 = 2,950,000 immediately
    const checkbox72h = screen.getByRole('checkbox', { name: /โปรจองด่วน 72 ชม\./i });
    fireEvent.click(checkbox72h);

    await waitFor(() => {
      expect(screen.getByText('฿2,950,000')).toBeInTheDocument();
    });

    // Click secondary promotion "ไม่เอาแลกส่วนลด ฿150,000" for 2-storey -> extra -150,000 => 2,800,000
    fireEvent.click(screen.getByRole('button', { name: /ไม่เอาแลกส่วนลด ฿150,000/i }));

    await waitFor(() => {
      expect(screen.getByText('฿2,800,000')).toBeInTheDocument();
    });

    // Switch to 1-storey -> fridge becomes 8.3 คิว and secondary discount button shows ฿100,000
    fireEvent.click(screen.getByRole('button', { name: /1 ชั้น \(8\.3 คิว\)/i }));

    await waitFor(() => {
      expect(screen.getByText(/ตู้เย็น ขนาด 8\.3 คิว/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /ไม่เอาแลกส่วนลด ฿100,000/i })).toBeInTheDocument();
    });

    // Clicking secondary discount on 1-storey deducts 100,000 => 2,900,000
    fireEvent.click(screen.getByRole('button', { name: /ไม่เอาแลกส่วนลด ฿100,000/i }));

    await waitFor(() => {
      expect(screen.getByText('฿2,900,000')).toBeInTheDocument();
    });
  });
});
