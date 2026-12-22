'use client';

import React from 'react';
import type { PixelPlatform, PixelRow, PublicPixel } from '@/lib/pixels';

export interface PixelsData {
  pixels: PixelRow[];
  found: (PublicPixel & { landings: string[] })[];
  landings: { id: string; name: string; slug: string; published: boolean }[];
  canManage: boolean;
}

export async function pixelsApi<T = PixelsData>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || 'No se pudo completar. Inténtalo de nuevo.');
  return d;
}

export function PlatformLogo({ platform, className = 'w-10 h-10' }: { platform: PixelPlatform; className?: string }) {
  return platform === 'meta' ? (
    <span className={`${className} rounded-xl bg-[#0866FF] text-white flex items-center justify-center shrink-0`} aria-hidden>
      <svg viewBox="0 0 24 24" className="w-1/2 h-1/2" fill="currentColor"><path d="M14 8.5V6.8c0-.8.5-1 .9-1H17V2.2L14.200 2.200C11 2.200 10 4.500 10 6.300v2.200H7.500V12H10v10h4V12h2.700l.5-3.500z" /></svg>
    </span>
  ) : (
    <span className={`${className} rounded-xl bg-black text-white flex items-center justify-center shrink-0`} aria-hidden>
      <svg viewBox="0 0 24 24" className="w-1/2 h-1/2" fill="currentColor"><path d="M16.500 2h-3.400v13.600a2.900 2.900 0 1 1-2.900-2.900c.3 0 .6 0 .9.1V9.300a6.400 6.400 0 1 0 5.400 6.300V8.700a8 8 0 0 0 4.500 1.400V6.700a4.600 4.600 0 0 1-4.500-4.700z" /></svg>
    </span>
  );
}
