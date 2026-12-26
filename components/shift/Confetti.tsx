'use client';

import React, { useMemo } from 'react';

const COLORS = ['#10C569', '#0A6CF0', '#F59E0B', '#F43F5E', '#0F172A'];
// Inside a "relative overflow-hidden" box. Not shown with reduced motion (globals.css).
export default function Confetti() {
  const bits = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => {
        const a = (Math.PI * (i + 0.5)) / 36;
        const far = 120 + ((i * 53) % 130);
        return { x: Math.cos(a) * far * 1.4, y: 60 - Math.sin(a) * far, r: (i * 97) % 540, c: COLORS[i % COLORS.length], d: (i % 6) * 0.03 };
      }),
    [],
  );
  return (
    <span aria-hidden className="absolute left-1/2 top-16 pointer-events-none">
      {bits.map((b, i) => (
        <span key={i} className="kx-confetti absolute block w-2 h-3 rounded-[2px]" style={{ background: b.c, animationDelay: `${b.d}s`, ['--x' as string]: `${b.x}px`, ['--y' as string]: `${b.y}px`, ['--r' as string]: `${b.r}deg` }} />
      ))}
    </span>
  );
}
