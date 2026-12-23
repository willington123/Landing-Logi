'use client';

// The wait while the AI writes and draws a landing: real progress, and what it's working on right now.
import React, { useEffect, useState } from 'react';

const WRITING = ['Mirando tu foto y los datos del producto…', 'Escribiendo los textos de tu página…', 'La IA sigue escribiendo. Suele tardar un poco…', 'Buscando la mejor forma de contarlo…'];

export default function CreatingLanding({ photo, tasks }: { photo: string | null; tasks: { key: string; label: string; state: string }[] }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const from = Date.now();
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - from) / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  const done = tasks.filter((t) => t.state === 'done' || t.state === 'error').length;
  const running = tasks.filter((t) => t.state === 'running');
  const written = tasks.some((t) => t.key === 'copy' && t.state === 'done');
  // Some photos may never start (the AI proposed fewer ingredients): nothing running after the texts means it's finishing.
  const now = !written
    ? WRITING[Math.min(WRITING.length - 1, Math.floor(seconds / 8))]
    : running.length
      ? `Dibujando: ${running[0].label}`
      : done === 1 && tasks.length > 1
        ? 'Preparando las fotos…'
        : 'Armando la página y guardándola…';
  const width = tasks.length ? Math.max(4, Math.round((done / tasks.length) * 100)) : 4;
  return (
    <div className="mb-6 rounded-2xl border border-slate-200 bg-slate-50 p-5">
      <div className="flex items-center gap-4">
        {photo && (
          <div className="relative w-20 h-20 shrink-0 rounded-2xl overflow-hidden border border-slate-200 bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="" className="w-full h-full object-cover" />
            <span className="kx-scan absolute inset-x-0 h-[3px] bg-brand-green shadow-[0_0_14px_4px_rgba(16,197,105,0.55)]" aria-hidden="true" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-black text-slate-900">Creando tu landing…</h3>
          <p role="status" className="text-sm font-medium text-slate-700">
            {now}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">No cierres esta ventana. Puede tardar unos minutos si Google está saturado.</p>
        </div>
      </div>
      <div className="mt-4 h-2 rounded-full bg-slate-200 overflow-hidden" role="progressbar" aria-label="Avance" aria-valuemin={0} aria-valuemax={tasks.length} aria-valuenow={done}>
        <div className="h-full rounded-full bg-brand-gradient transition-[width] duration-700" style={{ width: `${width}%` }} />
      </div>
      <p className="mt-1.5 flex justify-between text-xs text-slate-500 tabular-nums">
        <span>
          {done} de {tasks.length} listos
        </span>
        <span>
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </span>
      </p>
    </div>
  );
}
