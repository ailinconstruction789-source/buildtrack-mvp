import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MOBILE_ORDER,
  loadDashboardLayout,
  normalizeOrder,
  reorderOrderItems,
} from '@/lib/sales/dashboardLayoutOrder';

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
  Bar: () => null,
  LabelList: () => null,
}));

vi.mock('@/lib/sales/fetchWithoutLimit', () => ({
  fetchSalesWithoutLimit: vi.fn(async (table: string) => {
    if (table === 'plots') {
      return [
        {
          id: 'plot-1',
          plot_name: '10',
          selling_price: 3500000,
          land_appraisal_price: 3200000,
          project_name: 'ไอลิน6',
          sale_status: 'ready_for_sale',
        },
      ];
    }
    if (table === 'leads') {
      return [
        {
          id: 'lead-1',
          customer_name: 'คุณสมชาย ใจดี',
          project_name: 'ไอลิน6',
          status: 'Reserved',
          deal_type: 'sale',
          booking_date: '2026-10-05T05:00:00+00:00',
          interested_plot_id: 'plot-1',
          interested_plot_name: '10',
          expected_transfer_date: '2026-10-28',
        },
      ];
    }
    return [];
  }),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        in: vi.fn(() => Promise.resolve({ data: [], error: null })),
        order: vi.fn(() =>
          Promise.resolve({
            data: table === 'projects' ? [{ id: 'p1', name: 'ไอลิน6', is_closed: false }] : [],
            error: null,
          })
        ),
        then: vi.fn((resolve: (val: any) => void) => {
          if (table === 'projects') {
            resolve({ data: [{ id: 'p1', name: 'ไอลิน6', is_closed: false }], error: null });
          } else {
            resolve({ data: [], error: null });
          }
        }),
      })),
    })),
    rpc: vi.fn(async () => ({
      data: null,
      error: { message: 'CRM_PROJECT_SALES_SETUP_REQUIRED' },
    })),
  },
}));

import SalesDashboardExcelStyle from '../SalesDashboardExcelStyle';

function mockViewport(isMobile: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('max-width: 767px') ? isMobile : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('SalesDashboardExcelStyle - Mobile Portfolio First & Customizable Card Ordering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-20T05:00:00Z'));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('normalizes corrupted/partial saved orders safely and defaults mobile to portfolio first', () => {
    expect(DEFAULT_MOBILE_ORDER[0]).toBe('portfolio');
    const normalized = normalizeOrder(['ytd', 'invalid_id', 'ytd', 'portfolio'], DEFAULT_MOBILE_ORDER);
    expect(normalized[0]).toBe('ytd');
    expect(normalized[1]).toBe('portfolio');
    expect(normalized).toHaveLength(DEFAULT_MOBILE_ORDER.length);
    expect(new Set(normalized).size).toBe(DEFAULT_MOBILE_ORDER.length);

    const moved = reorderOrderItems(['a', 'b', 'c'], 'c', 'a');
    expect(moved).toEqual(['c', 'a', 'b']);
  });

  it('renders สรุปมูลค่าพอร์ตบ้าน as the first card on mobile and persists custom mobile order independently', async () => {
    mockViewport(true);
    const { container, unmount } = render(
      <SalesDashboardExcelStyle isActive={true} cacheUserScope="user-mobile-test" />
    );

    await waitFor(() => {
      expect(container.querySelector('[data-dashboard-mode="mobile"]')).not.toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'มุมมองละเอียด' }));

    const getMobileSectionIds = () =>
      Array.from(
        container.querySelectorAll('[data-dashboard-mode="mobile"] > [data-dashboard-section]')
      ).map(el => el.getAttribute('data-dashboard-section'));

    // Default mobile order puts portfolio (สรุปมูลค่าพอร์ตบ้าน) #1
    const initialIds = getMobileSectionIds();
    expect(initialIds[0]).toBe('portfolio');
    expect(initialIds[1]).toBe('pipeline');

    // Enter layout customization mode
    fireEvent.click(screen.getByRole('button', { name: /จัดเรียงการ์ด/ }));
    expect(screen.getByText(/📱 มุมมองมือถือ/)).toBeInTheDocument();

    // Move portfolio down 1 step -> pipeline becomes #1, portfolio becomes #2
    fireEvent.click(screen.getByRole('button', { name: 'เลื่อนสรุปมูลค่าพอร์ตบ้านลง' }));
    expect(getMobileSectionIds().slice(0, 2)).toEqual(['pipeline', 'portfolio']);

    // Move a lower section (รายชื่อลูกค้า) up 1 step
    const beforeCustomerMove = getMobileSectionIds();
    const customerIdx = beforeCustomerMove.indexOf('customer_list');
    expect(customerIdx).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'เลื่อนรายชื่อลูกค้า (Customer List)ขึ้น' }));
    expect(getMobileSectionIds().indexOf('customer_list')).toBe(customerIdx - 1);

    // Persisted in localStorage and restored on remount
    unmount();
    const remounted = render(
      <SalesDashboardExcelStyle isActive={true} cacheUserScope="user-mobile-test" />
    );
    await waitFor(() => {
      expect(remounted.container.querySelector('[data-dashboard-mode="mobile"]')).not.toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'มุมมองละเอียด' }));
    const restoredIds = Array.from(
      remounted.container.querySelectorAll('[data-dashboard-mode="mobile"] > [data-dashboard-section]')
    ).map(el => el.getAttribute('data-dashboard-section'));
    expect(restoredIds.slice(0, 2)).toEqual(['pipeline', 'portfolio']);

    // Reset restores portfolio back to #1
    fireEvent.click(screen.getByRole('button', { name: /จัดเรียงการ์ด/ }));
    fireEvent.click(screen.getByRole('button', { name: /รีเซ็ตค่าเริ่มต้น/ }));
    const resetIds = Array.from(
      remounted.container.querySelectorAll('[data-dashboard-mode="mobile"] > [data-dashboard-section]')
    ).map(el => el.getAttribute('data-dashboard-section'));
    expect(resetIds[0]).toBe('portfolio');
  }, 15000);

  it('keeps desktop layout order separate from mobile and allows reordering KPI columns, right stack, and lower sections', async () => {
    // Pre-customize mobile order first so we can verify desktop stays independent
    mockViewport(true);
    const mobileRender = render(
      <SalesDashboardExcelStyle isActive={true} cacheUserScope="user-shared-scope" />
    );
    await waitFor(() => {
      expect(mobileRender.container.querySelector('[data-dashboard-mode="mobile"]')).not.toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'มุมมองละเอียด' }));
    fireEvent.click(screen.getByRole('button', { name: /จัดเรียงการ์ด/ }));
    fireEvent.click(screen.getByRole('button', { name: 'เลื่อนสรุปมูลค่าพอร์ตบ้านลง' }));
    mobileRender.unmount();

    // Switch to desktop viewport
    mockViewport(false);
    const { container } = render(
      <SalesDashboardExcelStyle isActive={true} cacheUserScope="user-shared-scope" />
    );
    await waitFor(() => {
      expect(container.querySelector('[data-dashboard-mode="desktop"]')).not.toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'มุมมองละเอียด' }));

    const getDesktopSectionIds = () =>
      Array.from(
        container.querySelectorAll('[data-dashboard-mode="desktop"] > [data-dashboard-section]')
      ).map(el => el.getAttribute('data-dashboard-section'));

    // Desktop starts with its default order (kpi_row first)
    expect(getDesktopSectionIds()[0]).toBe('kpi_row');

    // Enter edit mode on desktop
    fireEvent.click(screen.getByRole('button', { name: /จัดเรียงการ์ด/ }));
    expect(screen.getByText(/🖥️ มุมมองคอมพิวเตอร์/)).toBeInTheDocument();

    // Swap right stack (move portfolio up above pipeline)
    fireEvent.click(screen.getByRole('button', { name: 'เลื่อนสรุปมูลค่าพอร์ตบ้านขึ้น' }));
    // Move project_chart up above kpi_row
    fireEvent.click(screen.getByRole('button', { name: 'เลื่อนกราฟยอดจองและโอนแต่ละโครงการขึ้น' }));

    expect(getDesktopSectionIds().slice(0, 2)).toEqual(['project_chart', 'kpi_row']);

    // Verify mobile order remained intact while desktop order was saved
    const saved = loadDashboardLayout('user-shared-scope');
    expect(saved.mobileOrder.slice(0, 2)).toEqual(['pipeline', 'portfolio']);
    expect(saved.desktopRightStack).toEqual(['portfolio', 'pipeline']);
    expect(saved.desktopSections.slice(0, 2)).toEqual(['project_chart', 'kpi_row']);
  }, 15000);
});
