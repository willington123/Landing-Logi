'use client';

// "Tu cita" (konnexa.lat/citas/<slug>/cita?c=…): the customer confirms, moves or cancels their own appointment.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, CalendarClock, Check, Gift, Loader2, MapPin, MessageCircle, Star, X } from 'lucide-react';
import { formatWhen, time12, type AppointmentStatus, type BookingInfo, type LoyaltyCard } from '@/lib/agenda';
import SlotChooser, { dayText, type Pick } from '@/components/agenda/SlotChooser';
import { CalendarButtons, Stars, mapsLink, theme } from '@/components/agenda/booking-ui';

interface Mine {
  start: string;
  end: string;
  status: AppointmentStatus;
  serviceId: string;
  service: string;
  staff: string;
  name: string;
  canChange: boolean;
  canReview: boolean;
  review: { stars: number; text: string } | null;
}
const LABEL: Record<AppointmentStatus, [string, string]> = {
  pending: ['Falta confirmar', 'bg-amber-100 text-amber-900'],
  confirmed: ['Confirmada', 'bg-emerald-100 text-emerald-900'],
  cancelled: ['Cancelada', 'bg-slate-200 text-slate-700'],
  completed: ['Ya asististe', 'bg-sky-100 text-sky-900'],
  no_show: ['No asististe', 'bg-slate-200 text-slate-700'],
};
const main = 'h-12 w-full rounded-xl bg-[var(--bk)] text-[var(--bk-ink)] text-[15px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40';
const second = 'h-12 w-full rounded-xl border border-slate-200 bg-white text-slate-800 text-[15px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40';

export default function ManageBooking({ slug, token }: { slug: string; token: string }) {
  const [info, setInfo] = useState<BookingInfo | null>(null);
  const [x, setX] = useState<Mine | null>(null);
  const [card, setCard] = useState<LoyaltyCard | null>(null);
  const [mode, setMode] = useState<'view' | 'move' | 'cancel'>('view');
  const [pick, setPick] = useState<Pick | null>(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rate, setRate] = useState({ stars: 0, text: '' });
  const api = `/api/public/booking/${slug}/cita`;
  const c = encodeURIComponent(token);

  useEffect(() => {
    fetch(`${api}?c=${c}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => (d.success ? (setInfo(d.info), setX(d.appointment), setCard(d.card)) : setError(d.error)))
      .catch(() => setError('No pudimos cargar tu cita. Revisa tu conexión.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const act = async (action: string, done: string, extra: object = {}) => {
    setBusy(true);
    setError('');
    try {
      const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ c: token, action, ...extra }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'No se pudo. Inténtalo de nuevo.');
      setX(d.appointment);
      setNotice(done);
      setMode('view');
      setPick(null);
      try {
        // Keep "Tu próxima cita" of the booking page up to date on this phone.
        const key = `kx-cita-${slug}`;
        const m = JSON.parse(localStorage.getItem(key) || 'null');
        if (m?.next?.manage === token) localStorage.setItem(key, JSON.stringify({ ...m, next: action === 'cancel' ? undefined : { ...m.next, start: d.appointment.start } }));
      } catch {}
      window.scrollTo({ top: 0 });
    } catch (e: any) {
      setError(e.message);
      if (/libre|ocupar/.test(e.message)) {
        setPick(null);
        setReload((n) => n + 1);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!info || !x)
    return (
      <main className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-4 p-6 text-center text-slate-700">
        {error ? (
          <>
            <p>{error}</p>
            <a href={`/citas/${slug}`} className="font-semibold underline">
              Ir a la página de reservas
            </a>
          </>
        ) : (
          <Loader2 className="w-6 h-6 animate-spin text-slate-400" aria-label="Cargando" />
        )}
      </main>
    );

  const b = info.business;
  const active = x.status === 'pending' || x.status === 'confirmed';
  const past = new Date(x.start).getTime() < Date.now();
  const when = formatWhen(x.start, b.timezone);
  const [label, tone] = LABEL[x.status];
  const bookable = info.services.some((s) => s.id === x.serviceId);
  return (
    <main className="min-h-screen bg-slate-50" style={theme(b.color)}>
      <header className="bg-[var(--bk)] text-[var(--bk-ink)]">
        <div className="max-w-md mx-auto px-5 py-5 flex items-center gap-3">
          {b.logo && <img src={b.logo} alt="" className="w-11 h-11 rounded-xl object-cover bg-white" />}
          <a href={`/citas/${slug}`} className="text-lg font-semibold truncate">
            {b.name}
          </a>
        </div>
      </header>
      <div className="max-w-md mx-auto px-5 py-6 space-y-4">
        {mode === 'move' ? (
          <>
            <button type="button" onClick={() => (setMode('view'), setError(''))} className="text-[14px] font-semibold text-slate-700 inline-flex items-center gap-1.5 h-10">
              <ArrowLeft className="w-4 h-4" /> Dejar mi cita como está
            </button>
            <h1 className="text-xl font-bold text-slate-900">Elige el nuevo horario</h1>
            {error && <p className="rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{error}</p>}
            <SlotChooser
              url={(date) => `/api/public/booking/${slug}/slots?serviceId=${encodeURIComponent(x.serviceId)}${date ? `&date=${date}` : ''}&c=${c}`}
              timezone={b.timezone}
              maxDaysAhead={b.maxDaysAhead}
              value={pick}
              onPick={setPick}
              reload={reload}
            />
            <div className="sticky bottom-0 -mx-5 px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] bg-white border-t border-slate-200">
              <button type="button" disabled={!pick || busy} className={main} onClick={() => pick && act('move', 'Listo, movimos tu cita.', pick)}>
                {busy && <Loader2 className="w-5 h-5 animate-spin" />} {pick ? `Mover al ${dayText(pick.date).split(',').pop()!.trim()}, ${time12(pick.time)}` : 'Elige una hora'}
              </button>
            </div>
          </>
        ) : (
          <>
            {notice && (
              <p className="rounded-xl bg-emerald-50 text-emerald-900 text-[14px] px-4 py-3 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" /> {notice}
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <h1 className="text-xl font-bold text-slate-900">Hola, {x.name}. Esta es tu cita</h1>
              <span className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold ${tone}`}>{label}</span>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-1.5 text-[15px] text-slate-700">
              <p className="font-semibold text-slate-900">{x.service}</p>
              <p className={`first-letter:uppercase ${x.status === 'cancelled' ? 'line-through' : ''}`}>{when}</p>
              {x.staff && <p>Con {x.staff}</p>}
              {b.address && (
                <a href={mapsLink(b.address)} target="_blank" rel="noreferrer" className="flex items-start gap-1.5 underline underline-offset-2 pt-1">
                  <MapPin className="w-4 h-4 mt-1 shrink-0" /> {b.address}
                </a>
              )}
            </div>
            {error && <p className="rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{error}</p>}
            {card && (
              <section aria-label="Cliente frecuente" className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                <h2 className="text-[16px] font-semibold text-slate-900">{card.available > 0 ? `Tienes ${card.available === 1 ? 'un bono' : `${card.available} bonos`}: ${card.reward}` : `Llevas ${card.visits} de ${card.every} visitas`}</h2>
                {card.every <= 12 && (
                  <div className="flex flex-wrap gap-2" aria-hidden="true">
                    {Array.from({ length: card.every }, (_, i) => (
                      <span key={i} className={`w-8 h-8 rounded-full flex items-center justify-center ${card.available > 0 || i < card.visits ? 'bg-[var(--bk)] text-[var(--bk-ink)]' : 'border border-slate-300 text-slate-400'}`}>
                        {i === card.every - 1 ? <Gift className="w-4 h-4" /> : (card.available > 0 || i < card.visits) && <Check className="w-4 h-4" />}
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-[14px] text-slate-600">{card.available > 0 ? 'Pídelo al llegar a tu cita.' : `Al completar ${card.every} ganas: ${card.reward}.`}</p>
              </section>
            )}
            {x.review ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <p className="text-[14px] text-slate-600">Tu opinión</p>
                <Stars value={x.review.stars} size="w-6 h-6" />
                {x.review.text && <p className="text-[15px] text-slate-800 whitespace-pre-line break-words">{x.review.text}</p>}
              </div>
            ) : (
              x.canReview && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <h2 className="text-[17px] font-semibold text-slate-900">¿Cómo te fue?</h2>
                  <div className="flex gap-1 -mx-1" role="radiogroup" aria-label="Calificación">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" role="radio" aria-checked={rate.stars === n} aria-label={`${n} ${n === 1 ? 'estrella' : 'estrellas'}`} onClick={() => setRate({ ...rate, stars: n })} className="p-1.5">
                        <Star className={`w-9 h-9 ${n <= rate.stars ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                      </button>
                    ))}
                  </div>
                  <textarea
                    className="w-full h-24 text-[16px] bg-white border border-slate-300 rounded-xl px-4 py-3 outline-none focus:border-[var(--bk)] focus:ring-2 focus:ring-[var(--bk-soft)]"
                    maxLength={500}
                    placeholder="Cuéntanos qué te gustó o qué podemos mejorar (opcional)"
                    aria-label="Tu opinión"
                    value={rate.text}
                    onChange={(e) => setRate({ ...rate, text: e.target.value })}
                  />
                  <button type="button" disabled={!rate.stars || busy} onClick={() => act('review', '¡Gracias por tu opinión!', rate)} className={main}>
                    {busy && <Loader2 className="w-5 h-5 animate-spin" />} Enviar opinión
                  </button>
                  <p className="text-[13px] text-slate-500">Puede verse en la página de {b.name} con tu primer nombre.</p>
                </div>
              )
            )}
            {mode === 'cancel' ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                <p className="text-[15px] text-slate-800">¿Cancelar tu cita? El horario queda libre para otra persona.</p>
                <button type="button" disabled={busy} onClick={() => act('cancel', 'Tu cita quedó cancelada.')} className="h-12 w-full rounded-xl bg-red-600 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40">
                  {busy && <Loader2 className="w-5 h-5 animate-spin" />} Sí, cancelar mi cita
                </button>
                <button type="button" disabled={busy} onClick={() => setMode('view')} className={second}>
                  No, dejarla
                </button>
              </div>
            ) : active && !past ? (
              <div className="space-y-2">
                {x.status === 'pending' && b.selfManage && (
                  <button type="button" disabled={busy} onClick={() => act('confirm', 'Gracias, tu asistencia quedó confirmada.')} className={main}>
                    {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />} Confirmar que asisto
                  </button>
                )}
                {x.canChange && (
                  <div className={bookable ? 'grid grid-cols-2 gap-2' : ''}>
                    {bookable && (
                      <button type="button" disabled={busy} onClick={() => (setMode('move'), setNotice(''))} className={second}>
                        <CalendarClock className="w-5 h-5" /> Cambiar
                      </button>
                    )}
                    <button type="button" disabled={busy} onClick={() => (setMode('cancel'), setNotice(''))} className={second}>
                      <X className="w-5 h-5" /> Cancelar
                    </button>
                  </div>
                )}
                {!x.canChange && b.selfManage && <p className="text-[14px] text-slate-600">Ya falta poco para tu cita y no se puede cambiar desde aquí. Si no puedes llegar, escríbenos.</p>}
                <CalendarButtons title={`${x.service} · ${b.name}`} start={x.start} end={x.end} address={b.address} link={typeof window === 'undefined' ? '' : window.location.href} icsUrl={`${api}?c=${c}&ics=1`} />
              </div>
            ) : (
              <a href={`/citas/${slug}${bookable ? `?servicio=${encodeURIComponent(x.serviceId)}` : ''}`} className={main}>
                Agendar otra cita
              </a>
            )}
            {b.whatsapp && (
              <a href={`https://wa.me/${b.whatsapp}?text=${encodeURIComponent(`Hola, te escribo por mi cita de ${x.service} del ${when}.`)}`} className={second}>
                <MessageCircle className="w-5 h-5 text-emerald-600" /> Escribir por WhatsApp
              </a>
            )}
            {b.policies && <p className="text-[13px] text-slate-500 whitespace-pre-line">{b.policies}</p>}
          </>
        )}
      </div>
    </main>
  );
}
