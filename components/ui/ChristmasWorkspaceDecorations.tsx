'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { isChristmasSeason } from '@/lib/ui/seasonalTheme';

export const CHRISTMAS_SNOW_STORAGE_KEY = 'buildtrack_christmas_snow_v1';

interface AmbientFlake {
  id: number;
  left: string;
  size: number;
  duration: string;
  delay: string;
  opacity: number;
  color: string;
  desktopOnly?: boolean;
}

// 14 crisp Ice Blue 6-point SVG snowflakes — clearly visible on white/light backgrounds, CSS-only
const WORKSPACE_FLAKES: AmbientFlake[] = [
  { id: 1, left: '5%', size: 16, duration: '13s', delay: '-2s', opacity: 0.72, color: '#0ea5e9' },
  { id: 2, left: '12%', size: 13, duration: '16.5s', delay: '-8s', opacity: 0.58, color: '#38bdf8' },
  { id: 3, left: '20%', size: 20, duration: '11.5s', delay: '-4s', opacity: 0.75, color: '#0284c7' },
  { id: 4, left: '28%', size: 14, duration: '15s', delay: '-10s', opacity: 0.62, color: '#38bdf8', desktopOnly: true },
  { id: 5, left: '36%', size: 18, duration: '12.5s', delay: '-1s', opacity: 0.7, color: '#0ea5e9' },
  { id: 6, left: '44%', size: 13, duration: '17s', delay: '-6s', opacity: 0.55, color: '#38bdf8', desktopOnly: true },
  { id: 7, left: '52%', size: 21, duration: '12s', delay: '-9s', opacity: 0.78, color: '#0284c7' },
  { id: 8, left: '60%', size: 15, duration: '14.8s', delay: '-3s', opacity: 0.65, color: '#0ea5e9', desktopOnly: true },
  { id: 9, left: '68%', size: 17, duration: '13.2s', delay: '-11s', opacity: 0.72, color: '#38bdf8' },
  { id: 10, left: '76%', size: 14, duration: '16s', delay: '-5s', opacity: 0.6, color: '#0ea5e9', desktopOnly: true },
  { id: 11, left: '84%', size: 19, duration: '12.2s', delay: '-7s', opacity: 0.76, color: '#0284c7' },
  { id: 12, left: '92%', size: 15, duration: '14s', delay: '-12s', opacity: 0.66, color: '#38bdf8' },
  { id: 13, left: '31%', size: 16, duration: '15.5s', delay: '-13s', opacity: 0.64, color: '#0ea5e9', desktopOnly: true },
  { id: 14, left: '72%', size: 18, duration: '13.8s', delay: '-2.5s', opacity: 0.7, color: '#38bdf8', desktopOnly: true },
];

export function useChristmasSnowPreference(isChristmasOverride?: boolean) {
  const isChristmas = isChristmasOverride ?? isChristmasSeason();
  const [snowEnabled, setSnowEnabled] = useState(false);

  useEffect(() => {
    if (!isChristmas || typeof window === 'undefined') {
      setSnowEnabled(false);
      return;
    }
    try {
      setSnowEnabled(window.localStorage.getItem(CHRISTMAS_SNOW_STORAGE_KEY) === '1');
    } catch {
      setSnowEnabled(false);
    }
  }, [isChristmas]);

  const toggleSnow = useCallback(() => {
    setSnowEnabled((prev) => {
      const next = !prev;
      try {
        if (typeof window !== 'undefined') {
          if (next) {
            window.localStorage.setItem(CHRISTMAS_SNOW_STORAGE_KEY, '1');
          } else {
            window.localStorage.removeItem(CHRISTMAS_SNOW_STORAGE_KEY);
          }
        }
      } catch {
        // Ignore storage quota / private mode errors
      }
      return next;
    });
  }, []);

  return { isChristmas, snowEnabled: isChristmas && snowEnabled, toggleSnow };
}

export function ChristmasWorkspaceTopBar() {
  return (
    <div
      data-testid="christmas-workspace-topbar"
      aria-hidden="true"
      className="fixed top-0 inset-x-0 h-[3px] z-[250] pointer-events-none bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500"
    />
  );
}

function SixPointSnowflakeSvg({ size, color }: { size: number; color: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ filter: 'drop-shadow(0 1px 2px rgba(14, 165, 233, 0.28))' }}
    >
      {/* 3 main intersecting axes */}
      <line x1="12" y1="2" x2="12" y2="22" />
      <line x1="3.34" y1="7" x2="20.66" y2="17" />
      <line x1="20.66" y1="7" x2="3.34" y2="17" />
      {/* Delicate crystal branches */}
      <polyline points="9.5 4.5 12 7 14.5 4.5" />
      <polyline points="9.5 19.5 12 17 14.5 19.5" />
      <polyline points="4.5 10.5 7.5 9.5 6.5 6.5" />
      <polyline points="19.5 13.5 16.5 14.5 17.5 17.5" />
      <polyline points="17.5 6.5 16.5 9.5 19.5 10.5" />
      <polyline points="6.5 17.5 7.5 14.5 4.5 13.5" />
    </svg>
  );
}

export function ChristmasWorkspaceSnowOverlay() {
  return (
    <div
      data-testid="christmas-workspace-snow"
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none overflow-hidden z-[180]"
    >
      {WORKSPACE_FLAKES.map((flake) => (
        <span
          key={flake.id}
          className={`bt-snowflake-spin absolute -top-6 inline-flex items-center justify-center ${
            flake.desktopOnly ? 'hidden sm:inline-flex' : ''
          }`}
          style={{
            left: flake.left,
            opacity: flake.opacity,
            animationDuration: flake.duration,
            animationDelay: flake.delay,
          }}
        >
          <SixPointSnowflakeSvg size={flake.size} color={flake.color} />
        </span>
      ))}
    </div>
  );
}

export function ChristmasHeaderGreetingPill({
  greeting,
  onNextGreeting,
}: {
  greeting: string;
  onNextGreeting: () => void;
}) {
  return (
    <button
      type="button"
      data-testid="christmas-header-greeting"
      onClick={onNextGreeting}
      title={`${greeting} (คลิกเพื่อสุ่มคำอวยพรใหม่)`}
      className="flex items-center gap-2 max-w-2xl px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-50 via-amber-50/85 to-rose-50 hover:from-emerald-100/80 hover:via-amber-50 hover:to-rose-100/80 border border-amber-200/80 text-slate-700 shadow-xs transition-all cursor-pointer group min-w-0 text-left"
    >
      <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
      <span className="text-xs font-bold text-emerald-950 leading-snug whitespace-normal break-words">
        {greeting}
      </span>
      <RefreshCw
        className="w-3 h-3 text-rose-400 group-hover:text-rose-600 group-hover:rotate-180 transition-transform duration-300 shrink-0"
        aria-hidden="true"
      />
    </button>
  );
}

export function ChristmasMobileGreetingBar({
  greeting,
  onNextGreeting,
  onDismiss,
}: {
  greeting: string;
  onNextGreeting: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      data-testid="christmas-mobile-greeting"
      className="w-full shrink-0 bg-gradient-to-r from-emerald-50 via-amber-50/90 to-rose-50 border-b border-amber-200/80 px-3 py-1.5 flex items-center gap-2 z-[95]"
    >
      <button
        type="button"
        onClick={onNextGreeting}
        className="flex-1 min-w-0 flex items-start gap-2 text-left active:opacity-75 transition-opacity"
        title="แตะเพื่อสุ่มคำอวยพรใหม่"
      >
        <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
        <span className="text-xs font-bold text-emerald-950 leading-snug whitespace-normal break-words">
          {greeting}
        </span>
      </button>
      <button
        type="button"
        onClick={onNextGreeting}
        aria-label="สุ่มคำอวยพรใหม่"
        className="p-1 rounded-lg text-rose-400 hover:text-rose-600 hover:bg-rose-100/60 shrink-0 transition-colors"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="ซ่อนแถบคำอวยพร"
        className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 shrink-0 transition-colors"
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
