import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MySalesWorkspace from '../MySalesWorkspace';
import type { SalesStartupData } from '@/types/salesStartup';

const mocks = vi.hoisted(() => ({ from: vi.fn(), read: vi.fn(), select: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { from: mocks.from } }));
vi.mock('@/lib/sales/fetchWithoutLimit', () => ({ fetchSalesWithoutLimit: mocks.read }));
vi.mock('next/dynamic', () => ({ default: () => function DynamicComponent() { return null; } }));

const user = { username: 'PIEW', role: 'Sales', id: 'U1' };
const projects = [{ name: 'Project A' }];
const getBase = (): SalesStartupData => ({
  leads: [{
    id: 'L1',
    customer_name: 'คุณแบม',
    phone: '0812345678',
    project_name: 'Project A',
    interested_plot_id: 'P1',
    sales_owner: 'PIEW',
    status: 'New',
    booking_date: '2026-01-01',
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
  }],
  plots: [{
    id: 'P1',
    plot_name: '1',
    project_name: 'Project A',
    customer_name: 'คุณแบม',
    customer_phone: '0812345678',
    highlight_note: 'จอง: คุณแบม',
    house_types: { type_name: 'Type A' }
  }],
});

let base: SalesStartupData;

beforeEach(() => {
  vi.clearAllMocks();
  base = getBase();
  mocks.read.mockImplementation((table: string) => Promise.resolve(table === 'leads' ? base.leads : table === 'plots' ? base.plots : []));
  mocks.select.mockResolvedValue({ data: [{ id: 1, username: 'PIEW', role: 'Sales' }], error: null });
  mocks.from.mockReturnValue({ select: mocks.select });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Customer Name & Phone Editing in My Sales Workspace', () => {
  it('renders edit button and opens the edit modal with current name and phone', async () => {
    render(<MySalesWorkspace currentUser={user} projects={projects} />);
    await screen.findByText('คุณแบม');

    const editBtn = screen.getByTitle('แก้ไขชื่อและเบอร์โทรลูกค้า');
    expect(editBtn).toBeInTheDocument();

    fireEvent.click(editBtn);

    expect(await screen.findByRole('heading', { name: 'แก้ไขข้อมูลลูกค้า' })).toBeInTheDocument();
    const nameInput = screen.getByPlaceholderText('เช่น นาย สมชาย ใจดี หรือ คุณสมชาย') as HTMLInputElement;
    const phoneInput = screen.getByPlaceholderText('เช่น 0812345678') as HTMLInputElement;

    expect(nameInput.value).toBe('คุณแบม');
    expect(phoneInput.value).toBe('0812345678');
  });

  it('successfully updates customer_name and phone in leads and plots tables and updates UI', async () => {
    const updateLead = vi.fn().mockImplementation((payload: any) => ({
      eq: vi.fn().mockImplementation(() => {
        Object.assign(base.leads[0], payload);
        return Promise.resolve({ error: null });
      })
    }));
    const updatePlot = vi.fn().mockImplementation((payload: any) => ({
      eq: vi.fn().mockImplementation(() => {
        Object.assign(base.plots[0], payload);
        return Promise.resolve({ error: null });
      })
    }));

    mocks.from.mockImplementation((table: string) => {
      if (table === 'leads') {
        return { update: updateLead, select: mocks.select };
      }
      if (table === 'plots') {
        return { update: updatePlot, select: mocks.select };
      }
      return { select: mocks.select };
    });

    const dispatchEventSpy = vi.spyOn(window, 'dispatchEvent');

    render(<MySalesWorkspace currentUser={user} projects={projects} />);
    await screen.findByText('คุณแบม');

    fireEvent.click(screen.getByTitle('แก้ไขชื่อและเบอร์โทรลูกค้า'));

    const nameInput = await screen.findByPlaceholderText('เช่น นาย สมชาย ใจดี หรือ คุณสมชาย');
    const phoneInput = screen.getByPlaceholderText('เช่น 0812345678');

    fireEvent.change(nameInput, { target: { value: 'นางสาว แบม สุภาพร' } });
    fireEvent.change(phoneInput, { target: { value: '0899999999' } });

    fireEvent.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));

    await waitFor(() => {
      expect(updateLead).toHaveBeenCalledWith(expect.objectContaining({
        customer_name: 'นางสาว แบม สุภาพร',
        phone: '0899999999',
      }));
    });

    // Check plot update
    await waitFor(() => {
      expect(updatePlot).toHaveBeenCalledWith(expect.objectContaining({
        customer_name: 'นางสาว แบม สุภาพร',
        customer_phone: '0899999999',
        highlight_note: 'จอง: นางสาว แบม สุภาพร',
      }));
    });

    // Check UI optimistic update
    expect(await screen.findByText('นางสาว แบม สุภาพร')).toBeInTheDocument();
    expect(await screen.findByText('0899999999')).toBeInTheDocument();

    // Check notice
    expect(await screen.findByText(/อัปเดตข้อมูลลูกค้าเป็น "นางสาว แบม สุภาพร" สำเร็จเรียบร้อยแล้ว/)).toBeInTheDocument();

    // Check sync event dispatched
    expect(dispatchEventSpy).toHaveBeenCalledWith(expect.objectContaining({
      type: 'buildtrack:sales_sync',
    }));
  });

  it('rejects saving when customer name is empty', async () => {
    render(<MySalesWorkspace currentUser={user} projects={projects} />);
    await screen.findByText('คุณแบม');

    fireEvent.click(screen.getByTitle('แก้ไขชื่อและเบอร์โทรลูกค้า'));

    const nameInput = await screen.findByPlaceholderText('เช่น นาย สมชาย ใจดี หรือ คุณสมชาย');
    fireEvent.change(nameInput, { target: { value: '   ' } });

    // The submit button is disabled when customerName.trim() is empty
    const submitBtn = screen.getByRole('button', { name: 'บันทึกการแก้ไข' });
    expect(submitBtn).toBeDisabled();
  });

  it('locks project and plot editing for booked customers while keeping name/phone editable', async () => {
    render(<MySalesWorkspace currentUser={user} projects={projects} />);
    await screen.findByText('คุณแบม');

    fireEvent.click(screen.getByTitle('แก้ไขชื่อและเบอร์โทรลูกค้า'));
    await screen.findByRole('heading', { name: 'แก้ไขข้อมูลลูกค้า' });

    expect(screen.getByText(/ล็อกการแก้โครงการและแปลง/)).toBeInTheDocument();
    expect(screen.queryByLabelText('โครงการที่สนใจ')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/แปลงที่สนใจ/)).not.toBeInTheDocument();
  });

  it('allows editing project, interested plot, channel, lead date, owner, and notes for pre-booking leads without writing to plots', async () => {
    base = {
      leads: [{
        id: 'L-PRE',
        customer_name: 'น้องแกก',
        phone: '',
        project_name: 'Project A',
        interested_plot_name: '10',
        interested_plot_id: 'PA-10',
        channel: 'Facebook',
        sales_owner: 'PIEW',
        agent_name: 'PIEW',
        status: 'New',
        crm_status: 'Follow-up — อยู่ระหว่างติดตาม',
        notes: 'โน้ตเดิม',
        lead_date: '2026-12-01T05:00:00Z',
        created_at: '2026-12-01T05:00:00Z',
        updated_at: '2026-12-01T05:00:00Z',
      }],
      plots: [
        { id: 'PA-10', plot_name: '10', project_name: 'Project A', has_customer: false, sale_status: 'active', house_types: { type_name: 'Type A' } },
        { id: 'PB-22', plot_name: '22', project_name: 'Project B', has_customer: false, sale_status: 'active', house_types: { type_name: 'Type B' } },
      ],
    };

    const updateLead = vi.fn().mockImplementation((payload: any) => ({
      eq: vi.fn().mockImplementation(() => {
        Object.assign(base.leads[0], payload);
        return Promise.resolve({ error: null });
      }),
    }));
    const updatePlot = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });

    mocks.select.mockResolvedValue({
      data: [
        { id: 1, username: 'PIEW', role: 'Sales' },
        { id: 2, username: 'BELL', role: 'Sales' },
      ],
      error: null,
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === 'leads') return { update: updateLead, select: mocks.select };
      if (table === 'plots') return { update: updatePlot, select: mocks.select };
      return { select: mocks.select };
    });

    render(<MySalesWorkspace currentUser={user} projects={[{ name: 'Project A' }, { name: 'Project B' }]} />);
    await screen.findByText('น้องแกก');

    fireEvent.click(screen.getByTitle('แก้ไขชื่อและเบอร์โทรลูกค้า'));
    await screen.findByRole('heading', { name: 'แก้ไขข้อมูลลูกค้า' });

    fireEvent.change(screen.getByLabelText('โครงการที่สนใจ'), { target: { value: 'Project B' } });
    fireEvent.change(screen.getByLabelText(/แปลงที่สนใจ/), { target: { value: '22' } });
    fireEvent.change(screen.getByLabelText('ช่องทางที่ติดต่อ'), { target: { value: 'Walk in' } });
    fireEvent.change(screen.getByLabelText('วันที่ได้ Lead'), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText('เซลล์ผู้ดูแล'), { target: { value: 'BELL' } });
    fireEvent.change(screen.getByLabelText('หมายเหตุ / รายละเอียด'), { target: { value: 'แก้ไขข้อมูลเรียบร้อย' } });

    fireEvent.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));

    await waitFor(() => expect(updateLead).toHaveBeenCalledTimes(1));
    const leadPayload = updateLead.mock.calls[0][0];
    expect(leadPayload).toMatchObject({
      customer_name: 'น้องแกก',
      project_name: 'Project B',
      interested_plot_name: '22',
      interested_plot_id: 'PB-22',
      channel: 'Walk in',
      source: 'Walk in',
      agent_name: 'BELL',
      notes: 'แก้ไขข้อมูลเรียบร้อย',
    });
    expect(leadPayload.lead_date).toContain('2026-12-05');
    // Changing channel to Walk in during edit must NOT invent actual_visit_date
    expect(leadPayload.actual_visit_date).toBeUndefined();
    // Pre-booking interested lead must NOT write to plots table
    expect(updatePlot).not.toHaveBeenCalled();
  });
});
