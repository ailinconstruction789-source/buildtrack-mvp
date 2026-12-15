'use client';

import React from 'react';
import { Sparkles } from 'lucide-react';

interface SnowflakeSpec {
  id: number;
  left: string;
  size: number;
  duration: string;
  delay: string;
  opacity: number;
  blur: boolean;
  desktopOnly?: boolean;
}

// Deterministic snowflake positions to prevent SSR/client hydration mismatches
const SNOWFLAKES: SnowflakeSpec[] = [
  { id: 1, left: '4%', size: 5, duration: '11s', delay: '-2s', opacity: 0.75, blur: false },
  { id: 2, left: '10%', size: 3, duration: '15s', delay: '-7s', opacity: 0.45, blur: false },
  { id: 3, left: '16%', size: 7, duration: '9.5s', delay: '-1s', opacity: 0.65, blur: true },
  { id: 4, left: '22%', size: 4, duration: '13s', delay: '-9s', opacity: 0.55, blur: false },
  { id: 5, left: '28%', size: 6, duration: '10.5s', delay: '-4s', opacity: 0.7, blur: false, desktopOnly: true },
  { id: 6, left: '34%', size: 3, duration: '16s', delay: '-11s', opacity: 0.4, blur: false },
  { id: 7, left: '40%', size: 5, duration: '12s', delay: '-3s', opacity: 0.65, blur: false, desktopOnly: true },
  { id: 8, left: '46%', size: 8, duration: '8.8s', delay: '-6s', opacity: 0.5, blur: true },
  { id: 9, left: '52%', size: 4, duration: '14s', delay: '-2.5s', opacity: 0.6, blur: false, desktopOnly: true },
  { id: 10, left: '58%', size: 5, duration: '11.5s', delay: '-8s', opacity: 0.7, blur: false },
  { id: 11, left: '64%', size: 3, duration: '15.5s', delay: '-5s', opacity: 0.45, blur: false, desktopOnly: true },
  { id: 12, left: '70%', size: 6, duration: '10s', delay: '-1.5s', opacity: 0.72, blur: false },
  { id: 13, left: '76%', size: 4, duration: '13.5s', delay: '-10s', opacity: 0.55, blur: false, desktopOnly: true },
  { id: 14, left: '82%', size: 7, duration: '9.2s', delay: '-3.5s', opacity: 0.6, blur: true },
  { id: 15, left: '88%', size: 4, duration: '12.5s', delay: '-6.5s', opacity: 0.65, blur: false },
  { id: 16, left: '94%', size: 5, duration: '11s', delay: '-4.2s', opacity: 0.7, blur: false },
  { id: 17, left: '13%', size: 4, duration: '14.5s', delay: '-12s', opacity: 0.5, blur: false, desktopOnly: true },
  { id: 18, left: '31%', size: 5, duration: '12.2s', delay: '-7.5s', opacity: 0.6, blur: false, desktopOnly: true },
  { id: 19, left: '49%', size: 3, duration: '16.5s', delay: '-9.5s', opacity: 0.4, blur: false, desktopOnly: true },
  { id: 20, left: '67%', size: 5, duration: '11.8s', delay: '-13s', opacity: 0.62, blur: false, desktopOnly: true },
  { id: 21, left: '85%', size: 3, duration: '15s', delay: '-8.2s', opacity: 0.45, blur: false, desktopOnly: true },
  { id: 22, left: '25%', size: 6, duration: '10.8s', delay: '-5.5s', opacity: 0.55, blur: true, desktopOnly: true },
  { id: 23, left: '61%', size: 7, duration: '9.8s', delay: '-0.8s', opacity: 0.52, blur: true, desktopOnly: true },
  { id: 24, left: '79%', size: 5, duration: '12.8s', delay: '-11.2s', opacity: 0.65, blur: false, desktopOnly: true },
];

const FAIRY_BULBS = [
  { x: 4, y: 15, color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.75)', delay: '0s' },
  { x: 11, y: 24, color: '#f87171', glow: 'rgba(248, 113, 113, 0.75)', delay: '0.6s' },
  { x: 18, y: 28, color: '#34d399', glow: 'rgba(52, 211, 153, 0.75)', delay: '1.2s' },
  { x: 25, y: 24, color: '#fef08a', glow: 'rgba(254, 240, 138, 0.8)', delay: '0.3s' },
  { x: 32, y: 15, color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.75)', delay: '1.5s' },
  { x: 39, y: 23, color: '#fb7185', glow: 'rgba(251, 113, 133, 0.75)', delay: '0.9s' },
  { x: 46, y: 28, color: '#fef08a', glow: 'rgba(254, 240, 138, 0.8)', delay: '0.2s' },
  { x: 54, y: 28, color: '#34d399', glow: 'rgba(52, 211, 153, 0.75)', delay: '1.1s' },
  { x: 61, y: 23, color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.75)', delay: '0.5s' },
  { x: 68, y: 15, color: '#f87171', glow: 'rgba(248, 113, 113, 0.75)', delay: '1.4s' },
  { x: 75, y: 24, color: '#fef08a', glow: 'rgba(254, 240, 138, 0.8)', delay: '0.8s' },
  { x: 82, y: 28, color: '#34d399', glow: 'rgba(52, 211, 153, 0.75)', delay: '0.1s' },
  { x: 89, y: 24, color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.75)', delay: '1.3s' },
  { x: 96, y: 15, color: '#fb7185', glow: 'rgba(251, 113, 133, 0.75)', delay: '0.7s' },
];

export function ChristmasBackdrop() {
  return (
    <div
      data-testid="christmas-login-backdrop"
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none overflow-hidden z-0"
    >
      {/* Subtle festive night sky radial glow */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 45% at 50% -5%, rgba(251, 191, 36, 0.14), transparent 65%), radial-gradient(ellipse 60% 50% at 15% 100%, rgba(16, 185, 129, 0.14), transparent 65%), radial-gradient(ellipse 60% 50% at 85% 95%, rgba(225, 29, 72, 0.13), transparent 65%)',
        }}
      />

      {/* Top warm fairy lights garland */}
      <div className="absolute top-0 inset-x-0 h-14 overflow-hidden">
        <svg
          viewBox="0 0 1000 56"
          preserveAspectRatio="none"
          className="w-full h-14 opacity-90"
        >
          <path
            d="M0,10 Q165,42 330,12 T670,12 T1000,10"
            fill="none"
            stroke="rgba(226, 232, 240, 0.22)"
            strokeWidth="1.5"
          />
        </svg>
        {FAIRY_BULBS.map((bulb, idx) => (
          <span
            key={idx}
            className={`bt-fairy-bulb absolute rounded-full ${idx % 2 === 1 ? 'hidden sm:block' : ''}`}
            style={{
              left: `${bulb.x}%`,
              top: `${bulb.y}px`,
              width: '8px',
              height: '8px',
              backgroundColor: bulb.color,
              boxShadow: `0 0 10px 3px ${bulb.glow}`,
              animationDelay: bulb.delay,
            }}
          />
        ))}
      </div>

      {/* Gentle snowfall */}
      {SNOWFLAKES.map((flake) => (
        <span
          key={flake.id}
          className={`bt-snowflake absolute -top-4 rounded-full bg-white ${flake.desktopOnly ? 'hidden sm:block' : ''}`}
          style={{
            left: flake.left,
            width: `${flake.size}px`,
            height: `${flake.size}px`,
            opacity: flake.opacity,
            filter: flake.blur ? 'blur(1px)' : undefined,
            animationDuration: flake.duration,
            animationDelay: flake.delay,
          }}
        />
      ))}
    </div>
  );
}

export function ChristmasSantaHat({
  className = 'w-11 h-9 -top-4 -right-3 rotate-[14deg]',
}: {
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 52"
      className={`absolute drop-shadow-md pointer-events-none select-none ${className}`}
    >
      {/* Velvet crimson hat body */}
      <path
        d="M10 38 C12 16, 28 6, 46 11 C53 13, 57 18, 56 24 C49 20, 42 20, 38 25 C35 29, 36 34, 42 38 Z"
        fill="#dc2626"
      />
      {/* Subtle highlight fold */}
      <path
        d="M16 34 C19 20, 31 12, 44 14"
        fill="none"
        stroke="#fca5a5"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.55"
      />
      {/* Plush white fur brim */}
      <rect x="6" y="34" width="39" height="10" rx="5" fill="#f8fafc" stroke="#e2e8f0" strokeWidth="1" />
      {/* White pom-pom */}
      <circle cx="56" cy="24" r="5.5" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
    </svg>
  );
}

export function ChristmasCardAccents() {
  return (
    <>
      {/* Subtle top snow-frost shimmer */}
      <div
        aria-hidden="true"
        className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-emerald-500/80 via-amber-400/80 to-rose-500/80 pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="absolute -top-20 -right-20 w-44 h-44 bg-rose-500 rounded-full blur-3xl opacity-15 pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="absolute -bottom-20 -left-20 w-44 h-44 bg-emerald-600 rounded-full blur-3xl opacity-15 pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="absolute top-12 -left-16 w-32 h-32 bg-amber-400 rounded-full blur-3xl opacity-15 pointer-events-none"
      />
    </>
  );
}

export function ChristmasGreetingPill() {
  return (
    <div
      data-testid="christmas-greeting-pill"
      className="flex justify-center mb-6 relative z-10"
    >
      <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-rose-50 via-amber-50/90 to-emerald-50 border border-rose-200/70 text-[11px] font-bold tracking-wide text-rose-800 shadow-xs">
        <Sparkles aria-hidden="true" className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        <span>Merry Christmas &amp; Happy New Year</span>
        <Sparkles aria-hidden="true" className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
      </div>
    </div>
  );
}
