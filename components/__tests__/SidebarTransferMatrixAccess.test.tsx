import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import Sidebar from '../Sidebar';

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => Promise.resolve({ data: [] })),
    })),
  },
}));

const baseProps = {
  activeView: 'dashboard',
  setView: vi.fn(),
  setSelectedProject: vi.fn(),
  isAdmin: false,
  isOwner: false,
  isSiteEngineer: false,
  isProjectPlanner: false,
  isQC: false,
  isForeman: false,
  isSales: false,
  isSalesExecutive: false,
  isProcurement: false,
  isStore: false,
  isMobilePreview: false,
  setIsMobilePreview: vi.fn(),
  isMobileLayout: false,
  isChristmas: false,
  christmasSnowEnabled: false,
  onToggleChristmasSnow: vi.fn(),
};

describe('Sidebar Transfer Tracking Matrix visibility', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows ตารางติดตามบ้านรอโอน for Site Engineer and navigates on click', () => {
    const setView = vi.fn();
    const setSelectedProject = vi.fn();

    render(
      <Sidebar
        {...baseProps}
        isSiteEngineer={true}
        setView={setView}
        setSelectedProject={setSelectedProject}
      />
    );

    const buttons = screen.getAllByRole('button', { name: /ตารางติดตามบ้านรอโอน/i });
    expect(buttons).toHaveLength(1);

    fireEvent.click(buttons[0]);
    expect(setSelectedProject).toHaveBeenCalledWith(null);
    expect(setView).toHaveBeenCalledWith('transfer-tracking-matrix');
  });

  it('shows exactly one ตารางติดตามบ้านรอโอน button for Project Planner', () => {
    render(<Sidebar {...baseProps} isProjectPlanner={true} />);
    const buttons = screen.getAllByRole('button', { name: /ตารางติดตามบ้านรอโอน/i });
    expect(buttons).toHaveLength(1);
  });

  it('does not show ตารางติดตามบ้านรอโอน for Foreman or QC', () => {
    render(<Sidebar {...baseProps} isForeman={true} isQC={true} />);
    expect(screen.queryByRole('button', { name: /ตารางติดตามบ้านรอโอน/i })).toBeNull();
  });

  it('does not duplicate ตารางติดตามบ้านรอโอน when Admin/Owner/Sales flags are active', () => {
    render(<Sidebar {...baseProps} isAdmin={true} isSiteEngineer={true} />);
    const buttons = screen.getAllByRole('button', { name: /ตารางติดตามบ้านรอโอน/i });
    expect(buttons).toHaveLength(1);
  });
});
