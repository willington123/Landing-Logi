'use client';

// Full-screen preview for a chat photo or video, on the same page (no new tab). Closes with ✕, Esc or a
// click on the dark background; "Descargar" saves the file.

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';

export interface LightboxItem {
  kind: 'image' | 'video';
  src: string;
  /** Link that saves the file (our media route with ?name=, or the file's own address). */
  download: string;
  caption?: string;
}

export default function MediaLightbox({ item, onClose }: { item: LightboxItem; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={item.kind === 'video' ? 'Ver video' : 'Ver foto'} className="fixed inset-0 z-[200] flex flex-col bg-black/90" onClick={onClose}>
      <div className="flex items-center justify-end gap-2 p-3" onClick={(e) => e.stopPropagation()}>
        <a href={item.download} download className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-2 text-[13px] font-semibold text-white hover:bg-white/20">
          <Download className="w-4 h-4" /> Descargar
        </a>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-full bg-white/10 p-2 text-white hover:bg-white/20">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center px-3 pb-3">
        {item.kind === 'video' ? (
          <video src={item.src} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-lg" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.src} alt={item.caption || 'Foto'} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full object-contain rounded-lg" />
        )}
      </div>
      {item.caption && (
        <p className="px-4 pb-5 text-center text-[13.5px] text-white/90" onClick={(e) => e.stopPropagation()}>
          {item.caption}
        </p>
      )}
    </div>,
    document.body,
  );
}
