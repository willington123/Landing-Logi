'use client';

// Uploads one photo for the agenda (cover, logo, service, professional) and returns its address.
import React, { useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { compressImage, fileToDataUrl } from '@/lib/image-utils';

export async function uploadPhoto(file: File, maxSide = 1200): Promise<string> {
  const image = await compressImage(await fileToDataUrl(file), maxSide, 0.82);
  const res = await fetch('/api/agenda/cover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || 'No se pudo subir la foto.');
  return d.url;
}

export default function PhotoInput({ value, onChange, label, shape = 'w-14 h-14 rounded-xl', maxSide = 800 }: { value: string; onChange: (url: string) => void; label: string; shape?: string; maxSide?: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="shrink-0">
      <div className="relative w-fit">
        <label className={`${shape} overflow-hidden border ${value ? 'border-slate-200' : 'border-dashed border-slate-300 bg-slate-50'} flex items-center justify-center cursor-pointer hover:border-slate-400 text-slate-500 focus-within:ring-2 focus-within:ring-brand-navy/30`} title={label}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : value ? <img src={value} alt={label} className="w-full h-full object-cover" /> : <ImagePlus className="w-5 h-5" />}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={label}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setBusy(true);
              setError('');
              try {
                onChange(await uploadPhoto(file, maxSide));
              } catch (err: any) {
                setError(err.message);
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {value && (
          <button type="button" onClick={() => onChange('')} className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center" aria-label={`Quitar: ${label}`}>
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {error && <p className="text-[11px] text-red-600 mt-1 max-w-[160px]">{error}</p>}
    </div>
  );
}
