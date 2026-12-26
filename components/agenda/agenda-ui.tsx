'use client';

// Shared by the agenda's windows.
import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export async function call(url: string, method = 'GET', body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 !mt-0 z-50 bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-semibold text-slate-900">{title}</h3>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700" aria-label="Cerrar">
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const NotifyBox = ({ checked, onChange, many = false }: { many?: boolean; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-start gap-2 text-[13px] text-slate-700">
    <input type="checkbox" className="accent-[#0A6CF0] mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span>
      {many ? 'Avisarles por WhatsApp' : 'Avisarle por WhatsApp'}
      <span className="block text-[11px] text-slate-500">{many ? 'A quien no te haya escrito en las últimas 24 horas, le sale' : 'Si no te ha escrito en las últimas 24 horas, sale'} con la plantilla de recordatorio, que Meta cobra.</span>
    </span>
  </label>
);
