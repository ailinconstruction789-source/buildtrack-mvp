import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminDemoProjects from '@/components/admin/AdminDemoProjects';
import { createEmptyDemoLayout, createStarter10PlotsLayout, type DemoProject } from '@/lib/demoProjects';

const calls = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), save: vi.fn(), del: vi.fn() }));
vi.mock('@/lib/demoProjects', async original => ({
  ...await original<typeof import('@/lib/demoProjects')>(),
  listDemoProjects: calls.list,
  createDemoProject: calls.create,
  saveDemoProject: calls.save,
  deleteDemoProject: calls.del,
}));

const project = (): DemoProject => ({
  id: 'd0000000-0000-4000-8000-000000000001',
  name: 'โครงการทดสอบ A',
  created_by: 'a0000000-0000-4000-8000-000000000001',
  created_at: '2026-11-14T00:00:00Z',
  updated_at: '2026-11-14T00:00:00Z',
  revision: 1,
  layout_data: {
    ...createEmptyDemoLayout(12, 8),
    plots: [{ id: 'A-01', plot_name: 'A-01', type: 'Type A', progress: 0, planned: 0, status: 'none' }],
    mapGrid: [{ id: '1-1', type: 'plot', x: 1, y: 1, plotId: 'A-01' }],
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  calls.list.mockResolvedValue([project()]);
  calls.create.mockResolvedValue(project());
  calls.del.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('Admin Demo projects (MapVisualizer sandbox)', () => {
  it('does not read data or offer creation to non-admins', () => {
    render(<AdminDemoProjects isAdmin={false} onBack={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('เฉพาะ Admin');
    expect(calls.list).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'สร้างโครงการ' })).not.toBeInTheDocument();
  });

  it('keeps creation disabled until trusted access and loading succeed', async () => {
    calls.list.mockRejectedValue(new Error('ยังยืนยันสิทธิ์ของบัญชีไม่ได้'));
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'สร้างโครงการ' })).toBeDisabled();
    expect(await screen.findByRole('alert')).toHaveTextContent('ยังยืนยันสิทธิ์');
    expect(screen.getByRole('button', { name: 'สร้างโครงการ' })).toBeDisabled();
  });

  it('discards a pending list when admin access is removed', async () => {
    let resolve!: (rows: DemoProject[]) => void;
    calls.list.mockReturnValue(new Promise<DemoProject[]>(done => { resolve = done; }));
    const view = render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    view.rerender(<AdminDemoProjects isAdmin={false} onBack={vi.fn()} />);
    await act(async () => resolve([project()]));
    expect(screen.queryByText('โครงการทดสอบ A')).not.toBeInTheDocument();
  });

  it('creates a project with the 10-plot starter layout (5 single-story / 5 two-story) by default and opens MapVisualizer', async () => {
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    await screen.findByText('โครงการทดสอบ A');
    expect(screen.queryByText(/สร้างจากผัง PDF/)).not.toBeInTheDocument();
    expect(screen.queryByText(/สร้าง Demo พร้อมผังตัวอย่าง/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('ชื่อโครงการ'), { target: { value: 'โครงการทดสอบ A' } });
    fireEvent.click(screen.getByRole('button', { name: 'สร้างโครงการ' }));

    expect(await screen.findByText('โครงการทดสอบ A MAP')).toBeInTheDocument();
    expect(calls.create).toHaveBeenCalledWith(
      'โครงการทดสอบ A',
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      createStarter10PlotsLayout(),
    );
    expect(screen.getByRole('button', { name: /จัดผัง/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /เพิ่มแปลง/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /บันทึกผัง Demo/ })).toBeDisabled();
  });

  it('retains the create UUID after an uncertain result so retry cannot duplicate it', async () => {
    calls.create.mockRejectedValueOnce(new Error('เครือข่ายขัดข้อง')).mockResolvedValueOnce(project());
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    await screen.findByText('โครงการทดสอบ A');
    fireEvent.change(screen.getByLabelText('ชื่อโครงการ'), { target: { value: 'โครงการทดสอบ A' } });
    fireEvent.click(screen.getByRole('button', { name: 'สร้างโครงการ' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'สร้างโครงการ' }));
    await screen.findByText('โครงการทดสอบ A MAP');
    expect(calls.create.mock.calls[0][1]).toBe(calls.create.mock.calls[1][1]);
  });

  it('supports adding a sandbox plot, editing map via MapVisualizer, and saving by revision', async () => {
    calls.save.mockImplementation(async (row, layout) => ({ ...row, layout_data: layout, revision: 2 }));
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    fireEvent.click(await screen.findByText('โครงการทดสอบ A'));
    expect(await screen.findByText('โครงการทดสอบ A MAP')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /เพิ่มแปลง/ }));
    fireEvent.change(screen.getByLabelText(/รหัสแปลง/), { target: { value: 'A-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันเพิ่มแปลง' }));

    fireEvent.click(screen.getByRole('button', { name: /บันทึกผัง Demo/ }));
    await screen.findByText('บันทึกแผนผัง Demo เรียบร้อยแล้ว');

    const [previous, nextLayout] = calls.save.mock.calls[0];
    expect(previous.revision).toBe(1);
    expect(nextLayout.plots.map((p: { plot_name: string }) => p.plot_name)).toEqual(['A-01', 'A-02']);
    expect(screen.getByRole('button', { name: /บันทึกผัง Demo/ })).toBeDisabled();
  });

  it('preserves unsaved edits after a save conflict and can reload latest server revision', async () => {
    calls.save.mockRejectedValueOnce(new Error('โครงการ Demo ถูกแก้ไขแล้วหรือสิทธิ์เปลี่ยน กรุณาโหลดใหม่ก่อนบันทึก'));
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    fireEvent.click(await screen.findByText('โครงการทดสอบ A'));
    await screen.findByText('โครงการทดสอบ A MAP');

    fireEvent.click(screen.getByRole('button', { name: /เพิ่มแปลง/ }));
    fireEvent.change(screen.getByLabelText(/รหัสแปลง/), { target: { value: 'B-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันเพิ่มแปลง' }));

    fireEvent.click(screen.getByRole('button', { name: /บันทึกผัง Demo/ }));
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: /บันทึกผัง Demo/ })).toBeEnabled();
    expect(screen.getByText(/มีการแก้ไขที่ยังไม่บันทึก/)).toBeInTheDocument();
    await waitFor(() => expect(calls.save).toHaveBeenCalledTimes(1));

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    calls.list.mockResolvedValueOnce([{ ...project(), revision: 2 }]);
    fireEvent.click(screen.getByText('โหลดข้อมูลล่าสุด'));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/มีการแก้ไขที่ยังไม่บันทึก/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('โหลดข้อมูลล่าสุด'));
    await screen.findByText('โหลดข้อมูลโครงการ Demo ล่าสุดแล้ว');
    expect(screen.getByText(/ฉบับบันทึก 2/)).toBeInTheDocument();
    expect(screen.queryByText(/มีการแก้ไขที่ยังไม่บันทึก/)).not.toBeInTheDocument();
    confirmSpy.mockRestore();
  });

  it('clears loaded demo data immediately if session changes during save', async () => {
    calls.save.mockRejectedValueOnce(new Error('บัญชีผู้ใช้เปลี่ยนระหว่างดำเนินการ กรุณาเปิดโครงการ Demo ใหม่'));
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    fireEvent.click(await screen.findByText('โครงการทดสอบ A'));
    await screen.findByText('โครงการทดสอบ A MAP');

    fireEvent.click(screen.getByRole('button', { name: /เพิ่มแปลง/ }));
    fireEvent.change(screen.getByLabelText(/รหัสแปลง/), { target: { value: 'C-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันเพิ่มแปลง' }));
    fireEvent.click(screen.getByRole('button', { name: /บันทึกผัง Demo/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('บัญชีผู้ใช้เปลี่ยน');
    expect(screen.queryByText('โครงการทดสอบ A MAP')).not.toBeInTheDocument();
    expect(screen.queryByText('โครงการทดสอบ A')).not.toBeInTheDocument();
  });

  it('warns before leaving when draft has unsaved changes', async () => {
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    fireEvent.click(await screen.findByText('โครงการทดสอบ A'));
    await screen.findByText('โครงการทดสอบ A MAP');

    fireEvent.click(screen.getByRole('button', { name: /เพิ่มแปลง/ }));
    fireEvent.change(screen.getByLabelText(/รหัสแปลง/), { target: { value: 'D-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันเพิ่มแปลง' }));

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByText('กลับรายการโครงการ Demo'));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('โครงการทดสอบ A MAP')).toBeInTheDocument();

    fireEvent.click(screen.getByText('กลับรายการโครงการ Demo'));
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(screen.queryByText('โครงการทดสอบ A MAP')).not.toBeInTheDocument();
    });
    confirmSpy.mockRestore();
  });

  it('can delete an old demo project from the list', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    await screen.findByText('โครงการทดสอบ A');
    fireEvent.click(screen.getByRole('button', { name: 'ลบโครงการ โครงการทดสอบ A' }));
    await screen.findByText(/ลบโครงการ Demo "โครงการทดสอบ A" แล้ว/);
    expect(calls.del).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('โครงการทดสอบ A')).not.toBeInTheDocument();
    confirmSpy.mockRestore();
  });

  it('draws 0.85 m normal and 1.15 m electric-pole sidewalks on grid edges and saves them', async () => {
    calls.save.mockImplementation(async (row, layout) => ({ ...row, layout_data: layout, revision: 2 }));
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    fireEvent.click(await screen.findByText('โครงการทดสอบ A'));
    await screen.findByText('โครงการทดสอบ A MAP');

    fireEvent.click(screen.getByRole('button', { name: /จัดผัง/ }));
    fireEvent.click(screen.getByRole('button', { name: 'ทางเท้า' }));

    expect(screen.getByRole('button', { name: '0.85 ม. (ปกติ)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /1\.15 ม\. \(ฝั่งเสาไฟ\)/ })).toHaveAttribute('aria-pressed', 'false');

    const gridEl = document.querySelector('[data-x="0"]')?.parentElement as HTMLElement;
    const canvasEl = gridEl.parentElement as HTMLElement;
    vi.spyOn(canvasEl, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 480,
      height: 320,
      right: 480,
      bottom: 320,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Click near horizontal edge (x=2, y=3) with 0.85 m selected -> clientX=100 (gx=2.5), clientY=121 (gy=3.025)
    fireEvent.mouseDown(gridEl, { clientX: 100, clientY: 121 });
    fireEvent.mouseUp(canvasEl);

    // Switch to 1.15 m (electric pole side) and click near horizontal edge (x=2, y=4) -> clientX=100, clientY=161
    fireEvent.click(screen.getByRole('button', { name: /1\.15 ม\. \(ฝั่งเสาไฟ\)/ }));
    expect(screen.getByRole('button', { name: /1\.15 ม\. \(ฝั่งเสาไฟ\)/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseDown(gridEl, { clientX: 100, clientY: 161 });
    fireEvent.mouseUp(canvasEl);

    expect(screen.getByTitle('ทางเท้า 0.85 ม. (ปกติ)')).toBeInTheDocument();
    expect(screen.getByTitle('ทางเท้า 1.15 ม. (ฝั่งเสาไฟฟ้า)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /บันทึกผัง Demo/ }));
    await screen.findByText('บันทึกแผนผัง Demo เรียบร้อยแล้ว');

    const [, savedLayout] = calls.save.mock.calls[0];
    expect(savedLayout.mapGrid).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'sidewalk-h-2-3', type: 'sidewalk-h', x: 2, y: 3, widthM: 0.85 }),
        expect.objectContaining({ id: 'sidewalk-h-2-4', type: 'sidewalk-h', x: 2, y: 4, widthM: 1.15 }),
      ]),
    );
  });

  it('draws RCP drainage pipes (3 specs) over sidewalks and across roads, places manholes, and erases top layer without removing underlying sidewalk', async () => {
    calls.save.mockImplementation(async (row, layout) => ({ ...row, layout_data: layout, revision: 2 }));
    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    fireEvent.click(await screen.findByText('โครงการทดสอบ A'));
    await screen.findByText('โครงการทดสอบ A MAP');

    fireEvent.click(screen.getByRole('button', { name: /จัดผัง/ }));

    const gridEl = document.querySelector('[data-x="0"]')?.parentElement as HTMLElement;
    const canvasEl = gridEl.parentElement as HTMLElement;
    vi.spyOn(canvasEl, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 480,
      height: 320,
      right: 480,
      bottom: 320,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // 1. Draw a 0.85 m sidewalk on horizontal edge (x=2, y=3)
    fireEvent.click(screen.getByRole('button', { name: 'ทางเท้า' }));
    fireEvent.mouseDown(gridEl, { clientX: 100, clientY: 121 });
    fireEvent.mouseUp(canvasEl);

    // 2. Draw Ø0.40 normal pipe ON TOP of that sidewalk at (x=2, y=3)
    fireEvent.click(screen.getByRole('button', { name: 'ท่อ คสล.' }));
    expect(screen.getByRole('button', { name: 'Ø0.40 ธรรมดา' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseDown(gridEl, { clientX: 100, clientY: 121 });
    fireEvent.mouseUp(canvasEl);

    // 3. Switch to Ø0.60 TIS Class 3 and draw vertically across road at (x=3, y=3) -> clientX=121 (gx=3.025), clientY=140 (gy=3.5)
    fireEvent.click(screen.getByRole('button', { name: 'Ø0.60 มอก.ชั้น 3' }));
    expect(screen.getByRole('button', { name: 'Ø0.60 มอก.ชั้น 3' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseDown(gridEl, { clientX: 121, clientY: 140 });
    fireEvent.mouseUp(canvasEl);

    // 4. Place all 3 manhole types: 0.70 m at (2, 3), 0.80 m at (3, 3), and 1.00 m water-quality pit in road at (3, 4)
    fireEvent.click(screen.getByRole('button', { name: 'บ่อพัก' }));
    expect(screen.getByRole('button', { name: 'บ่อพัก 0.70 ม.' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseDown(gridEl, { clientX: 80, clientY: 120 });
    fireEvent.mouseUp(canvasEl);

    fireEvent.click(screen.getByRole('button', { name: 'บ่อพัก 0.80 ม.' }));
    expect(screen.getByRole('button', { name: 'บ่อพัก 0.80 ม.' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseDown(gridEl, { clientX: 120, clientY: 120 });
    fireEvent.mouseUp(canvasEl);

    fireEvent.click(screen.getByRole('button', { name: 'บ่อตรวจน้ำ 1.00 ม.' }));
    expect(screen.getByRole('button', { name: 'บ่อตรวจน้ำ 1.00 ม.' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseDown(gridEl, { clientX: 120, clientY: 160 });
    fireEvent.mouseUp(canvasEl);

    expect(document.querySelector('[data-manhole="2:3"]')).toHaveAttribute('data-manhole-spec', 'mh-070');
    expect(document.querySelector('[data-manhole="2:3"]')).toHaveAttribute('data-manhole-outlet', '1-way');
    expect(document.querySelector('[data-manhole="3:3"]')).toHaveAttribute('data-manhole-spec', 'mh-080');
    expect(document.querySelector('[data-manhole="3:3"]')).toHaveAttribute('data-manhole-outlet', '2-way-elbow');
    expect(document.querySelector('[data-manhole="3:4"]')).toHaveAttribute('data-manhole-spec', 'wq-100');
    expect(document.querySelector('[data-manhole="3:4"]')).toHaveAttribute('data-manhole-outlet', '1-way');
    // Auto flow arrows point right along (2,3)->(3,3) and down along (3,3)->(3,4) toward WQ-1!
    expect(document.querySelector('[data-pipe-spec="rcp-40-std"]')).toHaveAttribute('data-flow-arrow', 'right');
    expect(document.querySelector('[data-pipe-spec="rcp-60-tis3"]')).toHaveAttribute('data-flow-arrow', 'down');

    // Extend another pipe from (3, 3) to the right (x=3, y=3 horizontal) -> (3, 3) automatically becomes 3-way!
    fireEvent.click(screen.getByRole('button', { name: 'ท่อ คสล.' }));
    fireEvent.mouseDown(gridEl, { clientX: 140, clientY: 121 });
    fireEvent.mouseUp(canvasEl);
    expect(document.querySelector('[data-manhole="3:3"]')).toHaveAttribute('data-manhole-outlet', '3-way');
    expect(document.querySelector('[data-manhole-summary-spec="mh-080"]')).toHaveTextContent('3 ทาง 1');

    // 5. Erase only the 1.00 m pit at (3, 4) — pipe, sidewalk, and other manholes remain intact!
    fireEvent.click(screen.getByRole('button', { name: 'ลบ' }));
    fireEvent.mouseDown(gridEl, { clientX: 120, clientY: 160 });
    fireEvent.mouseUp(canvasEl);
    expect(document.querySelector('[data-manhole="3:4"]')).not.toBeInTheDocument();
    expect(document.querySelector('[data-manhole="2:3"]')).toBeInTheDocument();
    expect(document.querySelector('[data-manhole="3:3"]')).toBeInTheDocument();
    expect(document.querySelector('[data-sidewalk-width="0.85"]')).toBeInTheDocument();
    expect(document.querySelector('[data-pipe-spec="rcp-40-std"]')).toBeInTheDocument();
    expect(document.querySelector('[data-pipe-spec="rcp-60-tis3"]')).toBeInTheDocument();

    // 6. Save (exits edit mode into House Mode) — manholes & drainage pipes hide until Utility Mode is toggled on
    fireEvent.click(screen.getByRole('button', { name: /บันทึกผัง Demo/ }));
    await screen.findByText('บันทึกแผนผัง Demo เรียบร้อยแล้ว');

    expect(document.querySelector('[data-manhole="2:3"]')).not.toBeInTheDocument();
    expect(document.querySelector('[data-pipe-spec="rcp-40-std"]')).not.toBeInTheDocument();
    expect(document.querySelector('[data-sidewalk-width="0.85"]')).toBeInTheDocument();

    // Switch to Utility Mode -> manholes & drainage pipes & auto summary appear
    fireEvent.click(screen.getByRole('button', { name: /โหมดบ้าน/ }));
    expect(await screen.findByRole('button', { name: /โหมดสาธารณูปโภค/ })).toBeInTheDocument();
    expect(document.querySelector('[data-manhole="2:3"]')).toHaveAttribute('data-manhole-spec', 'mh-070');
    expect(document.querySelector('[data-manhole="2:3"]')).toHaveAttribute('data-manhole-outlet', '1-way');
    expect(document.querySelector('[data-manhole="3:3"]')).toHaveAttribute('data-manhole-spec', 'mh-080');
    expect(document.querySelector('[data-manhole="3:3"]')).toHaveAttribute('data-manhole-outlet', '3-way');
    expect(screen.getByLabelText('สรุปแบบบ่อพักอัตโนมัติ')).toBeInTheDocument();
    expect(document.querySelector('[data-pipe-spec="rcp-40-std"]')).toBeInTheDocument();
    expect(document.querySelector('[data-pipe-spec="rcp-60-tis3"]')).toBeInTheDocument();

    const [, savedLayout] = calls.save.mock.calls[0];
    expect(savedLayout.mapGrid).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'sidewalk-h-2-3', type: 'sidewalk-h', x: 2, y: 3, widthM: 0.85 }),
        expect.objectContaining({ id: 'drainage-h-2-3', type: 'drainage-h', x: 2, y: 3, pipeSpec: 'rcp-40-std' }),
        expect.objectContaining({ id: 'drainage-v-3-3', type: 'drainage-v', x: 3, y: 3, pipeSpec: 'rcp-60-tis3' }),
        expect.objectContaining({ id: 'manhole-2-3', type: 'manhole', x: 2, y: 3, manholeSpec: 'mh-070' }),
        expect.objectContaining({ id: 'manhole-3-3', type: 'manhole', x: 3, y: 3, manholeSpec: 'mh-080' }),
      ]),
    );
    expect(savedLayout.mapGrid.some((c: { id: string }) => c.id === 'manhole-3-4')).toBe(false);
  });

  it('lets admin enter C-C distance on a drainage span, deducts half-manhole widths, and computes 1B pipe totals', async () => {
    const projectWithDrainage: DemoProject = {
      ...project(),
      layout_data: {
        ...createEmptyDemoLayout(12, 8),
        mapGrid: [
          { id: 'drainage-h-2-3', type: 'drainage-h', x: 2, y: 3, pipeSpec: 'rcp-40-std' },
          { id: 'manhole-2-3', type: 'manhole', x: 2, y: 3, manholeSpec: 'mh-070' },
          { id: 'manhole-3-3', type: 'manhole', x: 3, y: 3, manholeSpec: 'mh-080' },
        ],
      },
    };
    calls.list.mockResolvedValueOnce([projectWithDrainage]);
    calls.save.mockImplementation(async (row, layout) => ({ ...row, layout_data: layout, revision: 2 }));

    render(<AdminDemoProjects isAdmin onBack={vi.fn()} />);
    fireEvent.click(await screen.findByText('โครงการทดสอบ A'));
    await screen.findByText('โครงการทดสอบ A MAP');

    fireEvent.click(screen.getByRole('button', { name: /โหมดบ้าน/ }));
    expect(await screen.findByRole('button', { name: /โหมดสาธารณูปโภค/ })).toBeInTheDocument();

    // Enter C-C = 12 m and set flow direction MH-1 -> MH-2
    const spanBadge = document.querySelector('[data-drainage-span="drainage-h-2-3"]') as HTMLButtonElement;
    expect(spanBadge).toHaveTextContent('+ ระยะ');
    fireEvent.click(spanBadge);
    fireEvent.click(screen.getByRole('button', { name: 'MH-1 → MH-2' }));
    fireEvent.change(screen.getByLabelText(/ระยะกึ่งกลางบ่อถึงกึ่งกลางบ่อ/), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกระยะ' }));

    expect(document.querySelector('[data-drainage-span="drainage-h-2-3"]')).toHaveTextContent('12 ม.');
    expect(document.querySelector('[data-pipe-spec="rcp-40-std"]')).toHaveAttribute('data-flow-arrow', 'right');
    expect(document.querySelector('[data-pipe-grand-total-cc]')).toHaveTextContent('12.00 เมตร');
    expect(document.querySelector('[data-pipe-summary-spec="rcp-40-std"]')).toHaveTextContent('11.5 ท่อน');
    expect(document.querySelector('[data-pipe-summary-spec="rcp-40-std"]')).toHaveTextContent('สุทธิ 11.25 ม.');
    expect(document.querySelector('[data-pipe-summary-spec="rcp-40-std"]')).toHaveTextContent('สั่งซื้อ 12 ท่อน');

    fireEvent.click(screen.getByRole('button', { name: /บันทึกผัง Demo/ }));
    await screen.findByText('บันทึกแผนผัง Demo เรียบร้อยแล้ว');
    const [, savedLayout] = calls.save.mock.calls[0];
    expect(savedLayout.mapGrid).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'drainage-h-2-3', spanDistanceM: 12, flowDir: 'forward' }),
      ]),
    );
  });
});
