'use client';

// A small retro "desktop window" (title bar with _ □ ×, dark screen, monospaced text) for the Oficina overlays.
import React, { useState } from 'react';

export default function RetroWindow({ title, children, className = '', onClose }: { title: string; children: React.ReactNode; className?: string; onClose?: () => void }) {
  const [min, setMin] = useState(false);
  return (
    <div className={`rounded-[3px] border-2 border-[#4b5563] bg-[#151a22]/95 shadow-[3px_3px_0_rgba(0,0,0,0.35)] font-mono text-[11px] leading-[16px] text-slate-300 ${className}`}>
      <div className="flex items-center gap-1 border-b-2 border-[#4b5563] bg-gradient-to-b from-[#3f4754] to-[#2b313b] px-1.5 py-[3px]">
        <span className="flex-1 truncate text-[10px] font-bold uppercase tracking-wider text-slate-200">{title}</span>
        <button onClick={() => setMin((v) => !v)} aria-label={min ? 'Abrir' : 'Minimizar'} className="w-4 h-4 border border-slate-500 bg-[#4b5563] text-[9px] leading-none text-slate-100 hover:bg-slate-500">
          {min ? '□' : '_'}
        </button>
        {onClose && (
          <button onClick={onClose} aria-label="Cerrar" className="w-4 h-4 border border-red-900 bg-red-600 text-[9px] leading-none text-white hover:bg-red-500">
            ×
          </button>
        )}
      </div>
      {!min && <div className="px-2 py-1.5">{children}</div>}
    </div>
  );
}
