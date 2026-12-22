'use client';

// Editor → "Píxel y SEO": which pixels of the store's list work on this landing. The pixel written inside a landing (how it
// was done before) stays editable while it has one that isn't on the list.
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { PLATFORM_NAME, PIXEL_ID_HELP, cleanPixelId, pixelKey, validPixelId, type PixelPlatform } from '@/lib/pixels';
import type { LandingPageConfig } from '@/lib/types';
import { PlatformLogo, pixelsApi, type PixelsData } from './shared';

const FIELD = { meta: 'metaPixelId', tiktok: 'tiktokPixelId' } as const;

export default function LandingPixels({ landing, onChange }: { landing: LandingPageConfig; onChange: (patch: Partial<LandingPageConfig>) => void }) {
  const [data, setData] = useState<PixelsData | null>(null);
  const [error, setError] = useState(false);
  const [had] = useState({ meta: Boolean(landing.metaPixelId), tiktok: Boolean(landing.tiktokPixelId) });
  useEffect(() => {
    pixelsApi('/api/pixels').then(setData).catch(() => setError(true));
  }, []);
  const here = (data?.pixels || []).filter((p) => p.active && (p.landings === 'all' || p.landings.includes(landing.id)));
  const listed = new Set((data?.pixels || []).map(pixelKey));
  const own = (['meta', 'tiktok'] as PixelPlatform[]).filter((p) => (had[p] || error) && !listed.has(pixelKey({ platform: p, pixelId: landing[FIELD[p]] || '' })));
  return (
    <div className="space-y-3">
      {!data && !error && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
      {here.map((p) => (
        <div key={p.id} className="flex items-center gap-2.5">
          <PlatformLogo platform={p.platform} className="w-8 h-8" />
          <span className="min-w-0 text-xs">
            <strong className="block text-slate-900 truncate">{p.name || PLATFORM_NAME[p.platform]}</strong>
            <span className="block text-slate-500 truncate">{p.pixelId}</span>
          </span>
        </div>
      ))}
      {data && !here.length && !own.length && <p className="text-xs text-slate-600">Esta landing todavía no tiene píxel.</p>}
      {data && own.map((platform) => <OwnPixel key={platform} platform={platform} value={landing[FIELD[platform]] || ''} onChange={(v) => onChange({ [FIELD[platform]]: v })} />)}
      {error && <p className="text-xs text-red-600">No pudimos cargar los píxeles. Recarga la página.</p>}
      <Link href="/pixeles" target="_blank" className="inline-flex items-center h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:border-slate-300">
        {here.length || own.length ? 'Administrar píxeles' : 'Agregar un píxel'}
      </Link>
    </div>
  );
}

function OwnPixel({ platform, value, onChange }: { platform: PixelPlatform; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-700 mb-1">Píxel de {PLATFORM_NAME[platform]} escrito en esta landing</span>
      <input
        className="w-full h-10 text-sm bg-white border border-slate-200 rounded-lg px-3 outline-none focus:border-brand-navy/40"
        value={value}
        inputMode={platform === 'meta' ? 'numeric' : 'text'}
        onChange={(e) => onChange(cleanPixelId(platform, e.target.value))}
      />
      {value && !validPixelId(platform, value) && <span className="block text-[11px] text-red-600 mt-1">{PIXEL_ID_HELP[platform]}</span>}
    </label>
  );
}
