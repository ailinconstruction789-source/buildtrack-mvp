import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import {
  CHRISTMAS_SNOW_STORAGE_KEY,
  ChristmasHeaderGreetingPill,
  ChristmasMobileGreetingBar,
  ChristmasWorkspaceSnowOverlay,
  ChristmasWorkspaceTopBar,
  useChristmasSnowPreference,
} from '@/components/ui/ChristmasWorkspaceDecorations';
import { NEW_YEAR_WORK_GREETINGS, pickRandomNewYearGreeting } from '@/lib/ui/seasonalTheme';

function SnowToggleHarness({ isChristmasOverride }: { isChristmasOverride?: boolean }) {
  const { isChristmas, snowEnabled, toggleSnow } = useChristmasSnowPreference(isChristmasOverride);
  return (
    <div>
      {isChristmas && <ChristmasWorkspaceTopBar />}
      {isChristmas && snowEnabled && <ChristmasWorkspaceSnowOverlay />}
      <button type="button" onClick={toggleSnow}>
        {snowEnabled ? 'ON' : 'OFF'}
      </button>
    </div>
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('ChristmasWorkspaceDecorations', () => {
  it('defaults snow overlay to OFF, renders 6-point SVG snowflakes when ON, and persists per device', () => {
    const { unmount } = render(<SnowToggleHarness isChristmasOverride={true} />);

    expect(screen.getByTestId('christmas-workspace-topbar')).toBeInTheDocument();
    expect(screen.queryByTestId('christmas-workspace-snow')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'OFF' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'OFF' }));
    const overlay = screen.getByTestId('christmas-workspace-snow');
    expect(overlay).toBeInTheDocument();
    expect(overlay.querySelectorAll('svg').length).toBeGreaterThanOrEqual(12);
    expect(window.localStorage.getItem(CHRISTMAS_SNOW_STORAGE_KEY)).toBe('1');

    // Remount remembers device preference
    unmount();
    render(<SnowToggleHarness isChristmasOverride={true} />);
    expect(screen.getByTestId('christmas-workspace-snow')).toBeInTheDocument();

    // Toggle back OFF removes preference
    fireEvent.click(screen.getByRole('button', { name: 'ON' }));
    expect(screen.queryByTestId('christmas-workspace-snow')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(CHRISTMAS_SNOW_STORAGE_KEY)).toBeNull();
  });

  it('hides both top bar and snow overlay outside Christmas season even if previously enabled', () => {
    window.localStorage.setItem(CHRISTMAS_SNOW_STORAGE_KEY, '1');
    render(<SnowToggleHarness isChristmasOverride={false} />);

    expect(screen.queryByTestId('christmas-workspace-topbar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('christmas-workspace-snow')).not.toBeInTheDocument();
  });

  it('provides 20 unique New Year work greetings and avoids repeating the current greeting on re-roll', () => {
    expect(NEW_YEAR_WORK_GREETINGS).toHaveLength(20);
    expect(new Set(NEW_YEAR_WORK_GREETINGS).size).toBe(20);

    const first = NEW_YEAR_WORK_GREETINGS[0];
    const next = pickRandomNewYearGreeting(first, () => 0);
    expect(next).not.toBe(first);
    expect(NEW_YEAR_WORK_GREETINGS).toContain(next);
  });

  it('renders header greeting pill next to weather bar and triggers re-roll on click', () => {
    const onNext = vi.fn();
    render(
      <ChristmasHeaderGreetingPill
        greeting={NEW_YEAR_WORK_GREETINGS[0]}
        onNextGreeting={onNext}
      />,
    );

    const pill = screen.getByTestId('christmas-header-greeting');
    expect(pill).toHaveTextContent(NEW_YEAR_WORK_GREETINGS[0]);
    fireEvent.click(pill);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('renders mobile greeting bar with full text, re-roll, and dismiss support', () => {
    const onNext = vi.fn();
    const onDismiss = vi.fn();
    render(
      <ChristmasMobileGreetingBar
        greeting={NEW_YEAR_WORK_GREETINGS[1]}
        onNextGreeting={onNext}
        onDismiss={onDismiss}
      />,
    );

    const bar = screen.getByTestId('christmas-mobile-greeting');
    expect(bar).toHaveTextContent(NEW_YEAR_WORK_GREETINGS[1]);
    fireEvent.click(screen.getByRole('button', { name: 'สุ่มคำอวยพรใหม่' }));
    expect(onNext).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'ซ่อนแถบคำอวยพร' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
