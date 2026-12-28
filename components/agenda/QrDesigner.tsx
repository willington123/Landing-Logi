'use client';

// "Tu código QR": the booking page's code in designs by type of business, to print or to share.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, ImagePlus, Loader2, Share2 } from 'lucide-react';
import { drawQr, jpgFile, loadImage, ownPalette, pdfFile, pngFile, QR_SIZE, svgFile, type QrDesign, type QrDots, type QrFormat, type QrStyle } from '@/lib/qr-poster';
import { lookOf, LOOKS, type LookId } from '@/lib/booking-looks';
import type { AgendaSettings } from '@/lib/agenda';
import { card, input, primary } from '@/components/agenda/AgendaSetup';
import { TITLE_FONTS } from '@/components/agenda/booking-fonts';

const FORMATS: { id: QrFormat; label: string; use: string }[] = [
  { id: 'poster', label: 'Cartel', use: 'Tamaño carta, para imprimir y pegar en el local.' },
  { id: 'card', label: 'Tarjeta', use: 'De 9 × 5,5 cm. El PDF trae 8 por hoja, listas para recortar.' },
  { id: 'sticker', label: 'Sticker redondo', use: 'De 8 cm. El PDF trae 6 por hoja, listos para recortar.' },
  { id: 'story', label: 'Historia', use: 'Para estados de WhatsApp e historias de Instagram.' },
  { id: 'square', label: 'Publicación', use: 'Cuadrado, para Instagram o Facebook.' },
  { id: 'code', label: 'Solo el código', use: 'Para tus propios diseños. El SVG se agranda sin perder calidad.' },
];
const STYLES: { id: QrStyle; label: string }[] = [
  { id: 'art', label: 'Profesional' },
  { id: 'shapes', label: 'Formas' },
  { id: 'frame', label: 'Foto con formas' },
  { id: 'band', label: 'Foto y franja' },
  { id: 'icons', label: 'Dibujos' },
  { id: 'photo', label: 'Foto completa' },
  { id: 'light', label: 'Dos tonos' },
  { id: 'color', label: 'Un color' },
];
const PORTRAIT: QrFormat[] = ['poster', 'story'];
// Small pieces have no room for every design.
const FEWER: Partial<Record<QrFormat, QrStyle[]>> = { card: ['shapes', 'band', 'icons', 'photo', 'light', 'color'], sticker: ['shapes', 'icons', 'photo', 'light', 'color'] };
const DOTS: { id: QrDots; label: string }[] = [
  { id: 'soft', label: 'Suaves' },
  { id: 'round', label: 'Redondos' },
  { id: 'square', label: 'Cuadrados' },
];
type FileType = 'pdf' | 'png' | 'jpg' | 'svg';
const files = (f: QrFormat): FileType[] => (f === 'code' ? ['png', 'svg', 'jpg'] : f === 'story' || f === 'square' ? ['png', 'jpg'] : ['pdf', 'png', 'jpg']);

function Thumb({ design, label, on, onClick }: { design: QrDesign; label: string; on: boolean; onClick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawQr(ref.current, design, 220);
  }, [design]);
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-xl border-2 p-1 text-center ${on ? 'border-[#0A6CF0]' : 'border-transparent hover:border-slate-200'}`}>
      <span className="flex items-center justify-center h-28">
        <canvas ref={ref} aria-hidden="true" className="max-w-full max-h-full rounded-md" />
      </span>
      <span className="block pt-1 text-[12px] leading-tight font-medium text-slate-800">{label}</span>
    </button>
  );
}

export default function QrDesigner({ agenda, name, link, suggested }: { agenda: AgendaSettings; name: string; link: string; suggested: LookId }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [format, setFormat] = useState<QrFormat>('poster');
  const [style, setStyle] = useState<QrStyle>(lookOf(suggested).art ? 'art' : 'shapes');
  const [lookId, setLookId] = useState<LookId>(suggested);
  const [palette, setPalette] = useState(0); // -1 = the store's own color
  const [dots, setDots] = useState<QrDots>('soft');
  const [headline, setHeadline] = useState(lookOf(suggested).headlines[0]);
  const [target, setTarget] = useState('');
  const [photoUrl, setPhotoUrl] = useState(agenda.bookingCover || agenda.bookingPhotos[0] || '');
  const [logo, setLogo] = useState<HTMLImageElement | null | undefined>(undefined); // undefined = loading
  const [photo, setPhoto] = useState<HTMLImageElement | null | undefined>(undefined);
  const [art, setArt] = useState<{ id: LookId; img: HTMLImageElement | null } | null>(null);
  const [ready, setReady] = useState(''); // the look whose font is loaded
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [canShare, setCanShare] = useState(false);
  const look = lookOf(lookId);
  const photos = Array.from(new Set([agenda.bookingCover, ...agenda.bookingPhotos, photoUrl].filter(Boolean)));

  useEffect(() => {
    let live = true;
    loadImage(agenda.bookingLogo).then((x) => live && setLogo(x));
    return () => {
      live = false;
    };
  }, [agenda.bookingLogo]);
  useEffect(() => {
    let live = true;
    loadImage(photoUrl).then((x) => live && setPhoto(x));
    return () => {
      live = false;
    };
  }, [photoUrl]);
  useEffect(() => {
    let live = true;
    loadImage(look.art?.src || '').then((img) => live && setArt({ id: look.id, img }));
    return () => {
      live = false;
    };
  }, [look]);
  useEffect(() => {
    try {
      setCanShare(Boolean(navigator.canShare?.({ files: [new File([''], 'qr.png', { type: 'image/png' })] })));
    } catch {}
  }, []);
  // The canvas needs the font in memory before writing with it.
  useEffect(() => {
    let live = true;
    const f = TITLE_FONTS[look.font];
    const body = getComputedStyle(document.body).fontFamily || 'sans-serif';
    // Only the first family: the fallback is a font of the device (Arial), and asking for it fails where it isn't installed.
    const ask = (family: string, weight: number, italic = false) => document.fonts.load(`${italic ? 'italic ' : ''}${weight} 40px ${family.split(',')[0]}`).catch(() => []);
    Promise.all([...[600, 700, 800].map((w) => ask(look.font === 'inter' ? body : f.family, w, f.italic)), ask(body, 500), ask(body, 600)])
      .then(() => live && setReady(look.id));
    return () => {
      live = false;
    };
  }, [look]);

  const loaded = logo !== undefined && photo !== undefined && Boolean(ready) && art !== null;
  const design = useMemo<QrDesign | null>(() => {
    if (!loaded || ready !== look.id || art?.id !== look.id) return null;
    const body = getComputedStyle(document.body).fontFamily || 'sans-serif';
    const f = TITLE_FONTS[look.font];
    return {
      url: target ? `${link}?${target}` : link,
      format,
      style,
      dots,
      look,
      palette: look.palettes[palette] || ownPalette(agenda.bookingColor),
      name,
      headline,
      logo: logo || null,
      photo: photo || null,
      art: art.img,
      title: look.font === 'inter' ? { family: body } : f,
      font: body,
    };
  }, [loaded, ready, look, target, link, format, style, dots, palette, agenda.bookingColor, name, headline, logo, photo, art]);
  const styles = STYLES.filter((s) => FEWER[format]?.includes(s.id) ?? true).filter((s) => (s.id === 'art' ? Boolean(design?.art) && PORTRAIT.includes(format) : s.id !== 'photo' || photo));
  const thumbs = useMemo(() => (design ? Object.fromEntries(STYLES.map((s) => [s.id, { ...design, style: s.id }])) : {}), [design]);

  useEffect(() => {
    if (!design || !canvas.current) return;
    try {
      drawQr(canvas.current, design);
      setError('');
    } catch {
      setError('No pudimos crear el diseño. Recarga la página.');
    }
  }, [design]);
  const chooseFormat = (f: QrFormat) => {
    setFormat(f);
    if (style === 'art' && !PORTRAIT.includes(f)) return setStyle('shapes');
    if (style === 'shapes' && look.art && PORTRAIT.includes(f) && !PORTRAIT.includes(format)) return setStyle('art');
    if (FEWER[f] && !FEWER[f]!.includes(style)) setStyle(style === 'frame' ? (f === 'card' ? 'band' : 'shapes') : 'shapes');
  };
  const chooseLook = (id: LookId) => {
    // A phrase written by hand stays.
    if (LOOKS.some((l) => l.headlines.includes(headline))) setHeadline(lookOf(id).headlines[0]);
    setLookId(id);
    if (style === 'art' || style === 'shapes') setStyle(lookOf(id).art && PORTRAIT.includes(format) ? 'art' : 'shapes');
    if (palette > 0) setPalette(0);
  };

  const make = async (type: FileType) => {
    const c = canvas.current!;
    const blob = type === 'svg' ? svgFile(design!) : type === 'pdf' ? await pdfFile(c, format) : type === 'jpg' ? await jpgFile(c) : await pngFile(c);
    return new File([blob], `qr-${agenda.bookingSlug}-${format}.${type}`, { type: blob.type });
  };
  const run = async (what: string, type: FileType, use: (f: File) => unknown) => {
    setBusy(what);
    setError('');
    try {
      await use(await make(type));
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError('No se pudo crear el archivo. Inténtalo de nuevo.');
    } finally {
      setBusy('');
    }
  };
  const save = (f: File) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };

  const pill = (on: boolean) => `h-9 px-3 rounded-lg border text-[13px] font-medium ${on ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`;
  const title = 'block text-xs font-medium text-slate-600';
  const [w, h] = QR_SIZE[format];
  const palettes = [...look.palettes.map((p, i) => ({ i, p })), { i: -1, p: ownPalette(agenda.bookingColor) }];
  return (
    <div className={`${card} p-5 space-y-4`}>
      <div>
        <h3 className="text-[15px] font-semibold text-slate-900">Tu código QR</h3>
        <p className="text-xs text-slate-500">Elige tu tipo de negocio y un diseño. Tus clientes lo escanean y reservan.</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {FORMATS.map((f) => (
          <button key={f.id} type="button" aria-pressed={format === f.id} onClick={() => chooseFormat(f.id)} className={pill(format === f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      <div className="grid sm:grid-cols-[260px_1fr] gap-5 items-start">
        <div className="space-y-2 sm:sticky sm:top-4">
          <div className="h-[340px] flex items-center justify-center rounded-xl bg-slate-100 p-3 relative">
            {!loaded && <Loader2 className="absolute w-5 h-5 animate-spin text-slate-400" aria-label="Preparando el diseño" />}
            <canvas ref={canvas} role="img" aria-label="Vista previa del código QR" className={`max-w-full max-h-full ${format === 'sticker' ? 'rounded-full' : 'rounded-lg'} shadow ${loaded ? '' : 'invisible'}`} style={{ aspectRatio: `${w} / ${h}` }} />
          </div>
          <p className="text-[11px] text-slate-500">{FORMATS.find((f) => f.id === format)!.use}</p>
        </div>
        <div className="space-y-4 min-w-0">
          {format !== 'code' && (
            <>
              <label className="block">
                <span className={title}>Tipo de negocio</span>
                <select className={input} value={lookId} onChange={(e) => chooseLook(e.target.value as LookId)}>
                  {LOOKS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.id === 'simple' ? 'General' : l.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-1.5">
                <span className={title}>Diseño</span>
                <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 gap-1 -mx-1">
                  {styles.map((s) => thumbs[s.id] && <Thumb key={s.id} design={thumbs[s.id]} label={s.label} on={style === s.id} onClick={() => setStyle(s.id)} />)}
                </div>
              </div>
              <div className="space-y-1.5">
                <span className={title}>Foto</span>
                <div className="flex flex-wrap gap-1.5">
                  {photos.map((p, i) => (
                    <button key={p} type="button" aria-pressed={photoUrl === p} aria-label={`Usar la foto ${i + 1}`} onClick={() => setPhotoUrl(p)} className={`w-12 h-12 rounded-lg overflow-hidden border-2 ${photoUrl === p ? 'border-[#0A6CF0]' : 'border-transparent'}`}>
                      <img src={p} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                  {photos.length > 0 && (
                    <button type="button" aria-pressed={!photoUrl} onClick={() => setPhotoUrl('')} className={`${pill(!photoUrl)} h-12`}>
                      Sin foto
                    </button>
                  )}
                  <label className="h-12 px-3 rounded-lg border border-dashed border-slate-300 text-[13px] font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer hover:border-slate-400 focus-within:ring-2 focus-within:ring-brand-navy/30">
                    <ImagePlus className="w-4 h-4" /> Subir mi foto
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        setPhotoUrl(URL.createObjectURL(f));
                        if (!['photo', 'band', 'frame'].includes(style)) setStyle(format === 'card' ? 'band' : format === 'sticker' || format === 'poster' || format === 'story' ? 'photo' : 'frame');
                      }}
                    />
                  </label>
                </div>
              </div>
            </>
          )}
          <div className="flex flex-wrap gap-x-6 gap-y-4">
            <div className={style === 'art' && format !== 'code' ? 'hidden' : 'space-y-1.5'}>
              <span className={title}>Colores</span>
              <div className="flex gap-1.5">
                {palettes.map(({ i, p }) => (
                  <button key={i} type="button" aria-pressed={palette === i} aria-label={i < 0 ? 'Mi color' : `Colores ${i + 1}`} title={i < 0 ? 'Mi color' : undefined} onClick={() => setPalette(i)} className={`w-9 h-9 rounded-full overflow-hidden grid grid-cols-2 border-2 ring-1 ring-slate-200 ${palette === i ? 'border-[#0A6CF0] scale-110' : 'border-white'}`}>
                    {[p.bg, p.a, p.b, p.c].map((x, k) => (
                      <span key={k} style={{ background: x }} />
                    ))}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <span className={title}>Puntos del código</span>
              <div className="flex gap-1.5">
                {DOTS.map((x) => (
                  <button key={x.id} type="button" aria-pressed={dots === x.id} onClick={() => setDots(x.id)} className={pill(dots === x.id)}>
                    {x.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {format !== 'code' && (
            <div className="space-y-1.5">
              <label className="block">
                <span className={title}>Frase</span>
                <input className={input} maxLength={70} value={headline} onChange={(e) => setHeadline(e.target.value)} />
              </label>
              <div className="flex flex-wrap gap-1.5">
                {look.headlines
                  .filter((x) => x !== headline)
                  .map((x) => (
                    <button key={x} type="button" onClick={() => setHeadline(x)} className="min-h-8 px-2.5 py-1 rounded-full bg-slate-100 text-[12px] text-slate-700 hover:bg-slate-200 text-left">
                      {x}
                    </button>
                  ))}
              </div>
            </div>
          )}
          <label className="block">
            <span className={title}>Al escanearlo abre</span>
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
          <div className="space-y-1.5">
            <span className={title}>Descargar</span>
            <div className="flex flex-wrap gap-2">
              {files(format).map((t, i) => (
                <button key={t} type="button" disabled={!design || Boolean(busy)} onClick={() => run(t, t, save)} className={i ? `${pill(false)} inline-flex items-center gap-1.5 disabled:opacity-40` : primary}>
                  {busy === t ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} {t === 'pdf' ? 'PDF para imprimir' : t.toUpperCase()}
                </button>
              ))}
              {canShare && (
                <button type="button" disabled={!design || Boolean(busy)} onClick={() => run('share', 'png', (f) => navigator.share({ files: [f] }))} className={`${pill(false)} inline-flex items-center gap-1.5 disabled:opacity-40`}>
                  <Share2 className="w-4 h-4" /> Compartir
                </button>
              )}
            </div>
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      </div>
    </div>
  );
}
