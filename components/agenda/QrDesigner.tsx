'use client';

// "Tu código QR": the booking page's code with the business's look, to print or to share.
import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Share2 } from 'lucide-react';
import { drawQr, loadImage, QR_SIZE, type QrFormat, type QrStyle } from '@/lib/qr-poster';
import type { AgendaSettings } from '@/lib/agenda';
import { card, input, primary } from '@/components/agenda/AgendaSetup';

const FORMATS: { id: QrFormat; label: string; use: string }[] = [
  { id: 'poster', label: 'Cartel', use: 'Tamaño carta, para imprimir y pegar en el local.' },
  { id: 'story', label: 'Historia', use: 'Para estados de WhatsApp e historias de Instagram.' },
  { id: 'square', label: 'Publicación', use: 'Cuadrado, para Instagram o Facebook.' },
  { id: 'code', label: 'Solo el código', use: 'Para tarjetas, stickers o tus propios diseños.' },
];
const STYLES: { id: QrStyle; label: string }[] = [
  { id: 'color', label: 'Color' },
  { id: 'light', label: 'Dos tonos' },
  { id: 'photo', label: 'Foto' },
];

export default function QrDesigner({ agenda, name, link }: { agenda: AgendaSettings; name: string; link: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [format, setFormat] = useState<QrFormat>('poster');
  const [style, setStyle] = useState<QrStyle>('color');
  const [headline, setHeadline] = useState('Escanea y reserva tu cita');
  const [target, setTarget] = useState('');
  const [images, setImages] = useState<{ logo: HTMLImageElement | null; cover: HTMLImageElement | null } | null>(null);
  const [error, setError] = useState('');
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([loadImage(agenda.bookingLogo), loadImage(agenda.bookingCover)]).then(([logo, cover]) => live && setImages({ logo, cover }));
    return () => {
      live = false;
    };
  }, [agenda.bookingLogo, agenda.bookingCover]);
  useEffect(() => {
    try {
      setCanShare(Boolean(navigator.canShare?.({ files: [new File([''], 'qr.png', { type: 'image/png' })] })));
    } catch {}
  }, []);

  useEffect(() => {
    if (!images || !canvas.current) return;
    let live = true;
    const font = getComputedStyle(document.body).fontFamily || 'sans-serif';
    Promise.all([600, 800].map((w) => document.fonts.load(`${w} 40px ${font}`)))
      .catch(() => {})
      .then(() => {
        if (!live || !canvas.current) return;
        try {
          drawQr(canvas.current, { url: target ? `${link}?${target}` : link, format, style, color: agenda.bookingColor, name, headline, ...images, font });
          setError('');
        } catch {
          setError('No pudimos crear el diseño. Recarga la página.');
        }
      });
    return () => {
      live = false;
    };
  }, [images, format, style, headline, target, link, name, agenda.bookingColor]);

  const file = () => new Promise<File>((done, no) => canvas.current!.toBlob((b) => (b ? done(new File([b], `qr-${agenda.bookingSlug}-${format}.png`, { type: 'image/png' })) : no(new Error())), 'image/png'));
  const run = (what: (f: File) => unknown) => async () => {
    try {
      await what(await file());
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError('No se pudo crear la imagen. Inténtalo de nuevo.');
    }
  };
  const download = run((f) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });
  const share = run((f) => navigator.share({ files: [f] }));

  const pill = (on: boolean) => `h-9 px-3 rounded-lg border text-[13px] font-medium ${on ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`;
  const [w, h] = QR_SIZE[format];
  return (
    <div className={`${card} p-5 space-y-4`}>
      <div>
        <h3 className="text-[15px] font-semibold text-slate-900">Tu código QR</h3>
        <p className="text-xs text-slate-500">Con tu logo, tu color y tu foto de portada. Tus clientes lo escanean y reservan.</p>
      </div>
      <div className="grid sm:grid-cols-[220px_1fr] gap-5 items-start">
        <div className="h-[290px] flex items-center justify-center rounded-xl bg-slate-100 p-3 relative">
          {!images && <Loader2 className="absolute w-5 h-5 animate-spin text-slate-400" aria-label="Preparando el diseño" />}
          <canvas ref={canvas} role="img" aria-label="Vista previa del código QR" className={`max-w-full max-h-full rounded-lg shadow ${images ? '' : 'invisible'}`} style={{ aspectRatio: `${w} / ${h}` }} />
        </div>
        <div className="space-y-3 min-w-0">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600">Formato</span>
            <div className="flex flex-wrap gap-1.5">
              {FORMATS.map((f) => (
                <button key={f.id} type="button" aria-pressed={format === f.id} onClick={() => setFormat(f.id)} className={pill(format === f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">{FORMATS.find((f) => f.id === format)!.use}</p>
          </div>
          {format !== 'code' && (
            <>
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-600">Estilo</span>
                <div className="flex flex-wrap gap-1.5">
                  {STYLES.map((s) => (
                    <button key={s.id} type="button" disabled={s.id === 'photo' && !images?.cover} aria-pressed={style === s.id} onClick={() => setStyle(s.id)} className={`${pill(style === s.id)} disabled:opacity-40`}>
                      {s.label}
                    </button>
                  ))}
                </div>
                {images && !images.cover && <p className="text-[11px] text-slate-500">Para usar el estilo Foto, agrega una foto de portada en «Cómo se ve».</p>}
              </div>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Frase</span>
                <input className={input} maxLength={70} value={headline} onChange={(e) => setHeadline(e.target.value)} />
              </label>
            </>
          )}
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Al escanearlo abre</span>
            <select className={input} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Toda la página</option>
              <optgroup label="Un servicio">
                {agenda.services.filter((s) => s.active).map((s) => (
                  <option key={s.id} value={`servicio=${encodeURIComponent(s.id)}`}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Un profesional">
                {agenda.staff.filter((p) => p.active).map((p) => (
                  <option key={p.id} value={`profesional=${encodeURIComponent(p.id)}`}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!images} onClick={download} className={primary}>
              <Download className="w-4 h-4" /> Descargar imagen
            </button>
            {canShare && (
              <button type="button" disabled={!images} onClick={share} className={`${pill(false)} inline-flex items-center gap-1.5`}>
                <Share2 className="w-4 h-4" /> Compartir
              </button>
            )}
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      </div>
    </div>
  );
}
