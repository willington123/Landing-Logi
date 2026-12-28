'use client';

// "Página de reservas" for businesses with appointments: customize it, publish it and share it,
// with a live phone preview.
import React, { useEffect, useMemo, useState } from 'react';
import { Skeleton } from '@/components/layout/Loading';
import Link from 'next/link';
import { CalendarDays, Check, Copy, ExternalLink, ImagePlus, Loader2, MessageCircle, X } from 'lucide-react';
import { bookingInfo, slugify, type AgendaSettings, type Appointment } from '@/lib/agenda';
import { guessLook, lookOf, LOOKS, luminance, patternUrl, type BookingLook, type HeaderId, type ListId } from '@/lib/booking-looks';
import { TITLE_FONTS } from '@/components/agenda/booking-fonts';
import QrDesigner from '@/components/agenda/QrDesigner';
import ReviewsCard from '@/components/agenda/ReviewsCard';
import BookingPage from '@/components/agenda/BookingPage';
import { card, input, primary } from '@/components/agenda/AgendaSetup';
import PhotoInput, { uploadPhoto } from '@/components/agenda/PhotoInput';

const previewUrl = (serviceId: string, date: string, staffId: string) => `/api/agenda/availability?serviceId=${encodeURIComponent(serviceId)}${date ? `&date=${date}` : ''}${staffId ? `&staffId=${encodeURIComponent(staffId)}` : ''}`;

const previewNext = (staffId: string) => `/api/agenda/availability?next=1${staffId ? `&staffId=${encodeURIComponent(staffId)}` : ''}`;

const COLORS = ['#0A6CF0', '#111827', '#0F766E', '#7C3AED', '#DB2777', '#EA580C', '#B45309', '#15803D'];

const KNOWN_COLORS = [...COLORS, ...LOOKS.flatMap((l) => l.colors)].map((c) => c.toLowerCase());
const HEADERS: { id: HeaderId; label: string }[] = [
  { id: 'cover', label: 'A la izquierda' },
  { id: 'center', label: 'Centrada' },
  { id: 'hero', label: 'Foto grande' },
];
const LISTS: { id: ListId; label: string }[] = [
  { id: 'list', label: 'Lista' },
  { id: 'cards', label: 'Tarjetas' },
];

// A tiny drawing of the page with that design.
function LookButton({ look, color, on, suggested, onClick }: { look: BookingLook; color: string; on: boolean; suggested: boolean; onClick: () => void }) {
  const { bg, card: paper, line, dark, radius } = look.page;
  const font = TITLE_FONTS[look.font];
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`text-left rounded-xl border-2 p-1 ${on ? 'border-[#0A6CF0]' : 'border-transparent hover:border-slate-200'}`}>
      <span className="block rounded-lg overflow-hidden border border-slate-200" style={{ background: bg }} aria-hidden="true">
        <span className="block h-10" style={{ backgroundColor: color, backgroundImage: patternUrl(look, luminance(color) > 0.4 ? '#0f172a' : '#ffffff', 0.6), backgroundSize: '92px 75px' }} />
        <span className={`block px-2 pt-1.5 pb-2 space-y-1.5 ${look.header === 'center' ? 'text-center' : ''}`}>
          <span className="block text-[13px] leading-none truncate" style={{ fontFamily: font.family, fontStyle: font.italic ? 'italic' : undefined, fontWeight: 700, textTransform: look.upper ? 'uppercase' : undefined, color: dark ? '#f4f4f2' : '#17212b' }}>
            Tu negocio
          </span>
          <span className={look.list === 'cards' ? 'grid grid-cols-2 gap-1' : 'grid gap-1'}>
            {[0, 1].map((i) => (
              <span key={i} className={look.list === 'cards' ? 'h-7' : 'h-3'} style={{ background: paper, border: `1px solid ${line}`, borderRadius: Math.min(radius / 3, 6) }} />
            ))}
          </span>
        </span>
      </span>
      <span className="block px-1 pt-1 text-[12px] font-medium text-slate-800 leading-tight">{look.label}</span>
      {suggested && <span className="block px-1 text-[11px] text-emerald-700">Sugerido para ti</span>}
    </button>
  );
}

async function call(url: string, method = 'GET', body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}

export default function BookingEditor() {
  const [agenda, setAgenda] = useState<AgendaSettings | null>(null);
  const [draft, setDraft] = useState<AgendaSettings | null>(null);
  const [storeName, setStoreName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [copied, setCopied] = useState('');
  const [direct, setDirect] = useState(''); // direct link: "servicio=…" or "profesional=…"
  const [reviewed, setReviewed] = useState<Appointment[]>([]);
  const [showPreview, setShowPreview] = useState(false); // phone: full-screen preview

  useEffect(() => {
    Promise.all([call('/api/agenda/settings'), fetch('/api/settings', { cache: 'no-store' }).then((r) => r.json()).catch(() => null)])
      .then(([d, st]) => {
        const name = st?.settings?.storeName || st?.storeName || '';
        setStoreName(name);
        const a: AgendaSettings = d.agenda;
        // First time: suggest an address from the business name.
        const withSlug = a.bookingSlug ? a : { ...a, bookingSlug: slugify(name) };
        setAgenda(a);
        setDraft(withSlug);
      })
      .catch((e) => setError(e.message));
    call('/api/agenda/reviews')
      .then((d) => setReviewed(d.reviews))
      .catch(() => {});
  }, []);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://konnexa.lat';
  const link = draft?.bookingSlug ? `${origin}/citas/${draft.bookingSlug}` : '';
  const published = Boolean(agenda?.bookingEnabled && agenda.bookingSlug);
  const liveLink = published ? `${origin}/citas/${agenda!.bookingSlug}` : '';

  const preview = useMemo(() => (draft ? bookingInfo(draft, storeName || 'Tu negocio', null, reviewed) : null), [draft, storeName, reviewed]);

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!agenda || !draft || !preview) return <Skeleton shape="form" />;

  if (agenda.businessType !== 'appointments') {
    return (
      <div className={`${card} p-6 max-w-xl space-y-2`}>
        <p className="text-sm text-slate-700">La página de reservas es para negocios con citas.</p>
        <Link href="/agenda" className="text-sm font-semibold text-[#0A6CF0]">
          Activar la agenda →
        </Link>
      </div>
    );
  }

  const look = lookOf(draft.bookingLook);
  const guess = guessLook([preview.business.name, ...draft.services.map((s) => s.name)].join(' '));
  // A color chosen by hand stays; the ready-made ones change with the design.
  const chooseLook = (l: BookingLook) =>
    set({ bookingLook: l.id, bookingHeader: '', bookingList: '', ...(KNOWN_COLORS.includes(draft.bookingColor.toLowerCase()) ? { bookingColor: l.colors[0] || COLORS[0] } : {}) });
  const set = (patch: Partial<AgendaSettings>) => setDraft({ ...draft, ...patch });
  const dirty = JSON.stringify(draft) !== JSON.stringify(agenda);
  const missing = [!draft.services.some((s) => s.active) && 'servicios', !draft.staff.some((p) => p.active) && 'profesionales con horario'].filter(Boolean) as string[];

  const save = async (patch: Partial<AgendaSettings> = {}) => {
    setSaving(true);
    setMsg(null);
    try {
      const d = await call('/api/agenda/settings', 'PUT', { ...draft, ...patch });
      setAgenda(d.agenda);
      setDraft(d.agenda);
      setMsg({ ok: true, text: d.agenda.bookingEnabled ? 'Guardado. Tu página está publicada.' : 'Guardado.' });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setSaving(false);
    }
  };

  const addPhotos = async (files: File[]) => {
    const room = files.slice(0, 8 - draft.bookingPhotos.length);
    if (!room.length) return;
    setUploading(true);
    setMsg(null);
    try {
      const urls = await Promise.all(room.map((x) => uploadPhoto(x, 1400)));
      set({ bookingPhotos: Array.from(new Set([...draft.bookingPhotos, ...urls])).slice(0, 8) });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setUploading(false);
    }
  };

  const markCopied = (what: string) => {
    setCopied(what);
    setTimeout(() => setCopied(''), 1800);
  };
  const shareText = `Agenda tu cita con ${preview.business.name} aquí: ${liveLink}`;

  return (
    <div className="grid lg:grid-cols-[1fr_400px] gap-6 items-start">
      <div className="space-y-4">
        {/* publish + share */}
        <div className={`${card} p-5 space-y-3`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold text-slate-900">Tu página de reservas</h2>
              <p className="text-xs text-slate-500">Ponla en tu Instagram, tu perfil de WhatsApp, tus anuncios o imprime el código QR para el local.</p>
            </div>
            <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full ${published ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'}`}>
              {published ? 'Publicada' : 'Sin publicar'}
            </span>
          </div>
          {missing.length > 0 && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Antes de publicarla agrega {missing.join(' y ')} en{' '}
              <Link href="/agenda" className="font-semibold underline">
                Agenda
              </Link>
              : sin eso la página no tiene horas para ofrecer.
            </p>
          )}
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Dirección de tu página</span>
            <div className="flex items-center gap-1 text-[13px] mt-1">
              <span className="text-slate-500 whitespace-nowrap">{origin.replace(/^https?:\/\//, '')}/citas/</span>
              <input className={input} placeholder="barberia-el-parche" value={draft.bookingSlug} onChange={(e) => set({ bookingSlug: slugify(e.target.value) })} />
            </div>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {!published ? (
              <button disabled={saving || missing.length > 0 || draft.bookingSlug.length < 3} onClick={() => save({ bookingEnabled: true })} className={`${primary} bg-emerald-600`}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarDays className="w-4 h-4" />} Publicar mi página
              </button>
            ) : (
              <>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(liveLink);
                    markCopied('page');
                  }}
                  className={primary}
                >
                  {copied === 'page' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied === 'page' ? 'Copiado' : 'Copiar enlace'}
                </button>
                <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50">
                  <MessageCircle className="w-4 h-4 text-emerald-600" /> Compartir por WhatsApp
                </a>
                <a href={liveLink} target="_blank" rel="noreferrer" className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50">
                  <ExternalLink className="w-4 h-4" /> Abrir
                </a>
              </>
            )}
          </div>
          {published && (
            <div className="text-xs text-slate-600 space-y-1 min-w-0">
              <p className="font-mono text-slate-800 break-all">{liveLink}</p>
              <button onClick={() => save({ bookingEnabled: false })} className="text-slate-500 hover:text-red-600">
                Despublicar
              </button>
            </div>
          )}
          {published && (
            <div className="pt-3 border-t border-slate-100 space-y-1">
              <span className="text-xs font-medium text-slate-600">Enlace directo a un servicio o a un profesional (para un anuncio o una historia)</span>
              <div className="flex gap-2">
                <select className={input} value={direct} onChange={(e) => setDirect(e.target.value)} aria-label="Enlace directo a">
                  <option value="">Elige uno</option>
                  <optgroup label="Servicios">
                    {agenda.services.filter((s) => s.active).map((s) => (
                      <option key={s.id} value={`servicio=${encodeURIComponent(s.id)}`}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Profesionales">
                    {agenda.staff.filter((p) => p.active).map((p) => (
                      <option key={p.id} value={`profesional=${encodeURIComponent(p.id)}`}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <button
                  disabled={!direct}
                  onClick={() => {
                    navigator.clipboard.writeText(`${liveLink}?${direct}`);
                    markCopied('direct');
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  {copied === 'direct' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied === 'direct' ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            </div>
          )}
        </div>

        {published && <QrDesigner key={agenda.bookingLook} suggested={lookOf(agenda.bookingLook).id === 'simple' ? guess : agenda.bookingLook} agenda={{ ...draft, bookingSlug: agenda.bookingSlug }} name={preview.business.name} link={liveLink} />}

        {/* look */}
        <div className={`${card} p-5 space-y-4`}>
          <h3 className="text-[15px] font-semibold text-slate-900">Cómo se ve</h3>
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600">Diseño según tu negocio</span>
            <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-3 xl:grid-cols-5 gap-1.5 -mx-1">
              {LOOKS.map((l) => (
                <LookButton key={l.id} look={l} color={l.id === look.id ? draft.bookingColor : l.colors[0] || COLORS[0]} on={l.id === look.id} suggested={guess === l.id && guess !== 'simple'} onClick={() => chooseLook(l)} />
              ))}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Portada</span>
              <select className={input} value={draft.bookingHeader || look.header} onChange={(e) => set({ bookingHeader: e.target.value as HeaderId })}>
                {HEADERS.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Servicios</span>
              <select className={input} value={draft.bookingList || look.list} onChange={(e) => set({ bookingList: e.target.value as ListId })}>
                {LISTS.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Título</span>
            <input className={input} placeholder={storeName || 'Nombre de tu negocio'} value={draft.bookingTitle} onChange={(e) => set({ bookingTitle: e.target.value })} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Mensaje de bienvenida</span>
            <input className={input} placeholder="Agenda tu cita en un minuto." value={draft.bookingIntro} onChange={(e) => set({ bookingIntro: e.target.value })} />
          </label>
          <div>
            <span className="text-xs font-medium text-slate-600">Color</span>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              {Array.from(new Set([...look.colors, ...COLORS])).slice(0, 10).map((c) => (
                <button
                  key={c}
                  onClick={() => set({ bookingColor: c })}
                  className={`w-8 h-8 rounded-full border-2 ${draft.bookingColor.toLowerCase() === c.toLowerCase() ? 'border-slate-900 scale-110' : 'border-white shadow ring-1 ring-slate-200'}`}
                  style={{ background: c }}
                  aria-label={`Color ${c}`}
                />
              ))}
              <input type="color" value={draft.bookingColor} onChange={(e) => set({ bookingColor: e.target.value })} className="w-8 h-8 rounded-full border border-slate-200 cursor-pointer" aria-label="Otro color" />
            </div>
          </div>
          <div className="flex flex-wrap gap-6">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-600">Logo</span>
              <PhotoInput label="Logo" shape="w-20 h-20 rounded-2xl" value={draft.bookingLogo} onChange={(bookingLogo) => set({ bookingLogo })} />
            </div>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-600">Foto de portada</span>
              <PhotoInput label="Foto de portada" shape="w-44 h-20 rounded-2xl" maxSide={1600} value={draft.bookingCover} onChange={(bookingCover) => set({ bookingCover })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600">Fotos de tu local y tu trabajo ({draft.bookingPhotos.length} de 8)</span>
            <div className="flex flex-wrap gap-2">
              {draft.bookingPhotos.map((p, i) => (
                <span key={p} className="relative">
                  <img src={p} alt={`Foto ${i + 1}`} className="w-20 h-20 rounded-2xl object-cover border border-slate-200" />
                  <button type="button" onClick={() => set({ bookingPhotos: draft.bookingPhotos.filter((x) => x !== p) })} className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center" aria-label={`Quitar foto ${i + 1}`}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
              {draft.bookingPhotos.length < 8 && (
                <label className="w-20 h-20 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-slate-500 flex items-center justify-center cursor-pointer hover:border-slate-400 focus-within:ring-2 focus-within:ring-brand-navy/30" title="Agregar fotos">
                  {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploading}
                    className="sr-only"
                    aria-label="Agregar fotos"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = '';
                      addPhotos(files);
                    }}
                  />
                </label>
              )}
            </div>
          </div>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Instagram</span>
            <input className={input} placeholder="@tunegocio" value={draft.bookingInstagram} onChange={(e) => set({ bookingInstagram: e.target.value })} />
          </label>
          <label className="flex items-center gap-2 text-[13px] text-slate-700">
            <input type="checkbox" className="accent-[#0A6CF0]" checked={draft.bookingShowPrices} onChange={(e) => set({ bookingShowPrices: e.target.checked })} /> Mostrar los precios
          </label>
          <label className="flex items-center gap-2 text-[13px] text-slate-700">
            <input type="checkbox" className="accent-[#0A6CF0]" checked={draft.bookingShowReviews} onChange={(e) => set({ bookingShowReviews: e.target.checked })} /> Mostrar las opiniones de tus clientes
          </label>
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" className="accent-[#0A6CF0] mt-0.5" checked={draft.askReview} onChange={(e) => set({ askReview: e.target.checked })} />
            <span>
              Pedir la opinión por WhatsApp al marcar «Asistió»
              <span className="block text-[11px] text-slate-500">Solo si el cliente te escribió o tocó un botón en las últimas 24 horas, así no tiene costo.</span>
            </span>
          </label>
          <p className="text-[11px] text-slate-500">
            Los servicios, profesionales (con sus fotos), horarios, dirección y políticas salen de tu <Link href="/agenda" className="font-semibold text-[#0A6CF0]">Agenda</Link>.
          </p>
          <div className="flex items-center gap-3">
            <button disabled={saving || !dirty} onClick={() => save()} className={primary}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Guardar cambios
            </button>
            {msg && <span className={`text-xs ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</span>}
          </div>
        </div>
        <ReviewsCard agenda={agenda} list={reviewed} onChange={setReviewed} />
      </div>

      {/* phone: preview button + full-screen preview */}
      <button onClick={() => setShowPreview(true)} className="lg:hidden fixed right-4 bottom-[calc(76px+env(safe-area-inset-bottom))] z-30 h-11 px-4 rounded-full bg-slate-900 text-white text-sm font-semibold shadow-lg">
        Ver vista previa
      </button>
      {showPreview && (
        <div className="lg:hidden fixed inset-0 z-50 bg-slate-50 overflow-y-auto">
          <button onClick={() => setShowPreview(false)} className="fixed top-3 right-3 z-10 h-10 px-4 rounded-full bg-slate-900 text-white text-sm font-semibold shadow-lg">
            Cerrar vista previa
          </button>
          <BookingPage
            slug={draft.bookingSlug || 'vista-previa'}
            info={preview}
            preview
            slotsUrl={previewUrl}
            nextUrl={previewNext}
          />
        </div>
      )}

      {/* live preview */}
      <div className="hidden lg:block lg:sticky lg:top-6">
        <p className="text-[11px] font-semibold text-slate-500 mb-2 text-center">Vista previa</p>
        <div className="mx-auto w-[360px] h-[720px] rounded-[2.5rem] border-[10px] border-slate-900 bg-slate-900 shadow-xl overflow-hidden">
          <div className="relative w-full h-full overflow-y-auto rounded-[1.8rem] bg-slate-50">
            <BookingPage
              slug={draft.bookingSlug || 'vista-previa'}
              info={preview}
              preview
              slotsUrl={previewUrl}
            nextUrl={previewNext}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
