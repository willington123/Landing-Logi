'use client';

// Public booking page (konnexa.lat/citas/<slug>): the business and its services → who, day and time → name and WhatsApp.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarCheck2, Check, ChevronRight, Clock, Gift, Instagram, Loader2, MapPin, MessageCircle, Star, Users, X } from 'lucide-react';
import { addDays, DAY_NAMES, formatWhen, localParts, time12, type BookingInfo } from '@/lib/agenda';
import { iconPaths, lookOf, patternUrl, type IconId } from '@/lib/booking-looks';
import SlotChooser, { dayText, type Pick } from '@/components/agenda/SlotChooser';
import { Avatar, CalendarButtons, Stars, duration, mapsLink, money, theme } from '@/components/agenda/booking-ui';

const field = 'w-full h-12 text-[16px] bg-white border border-slate-300 rounded-xl px-4 outline-none focus:border-[var(--bk)] focus:ring-2 focus:ring-[var(--bk-soft)]';
const box = 'rounded-2xl border border-slate-200 bg-white';
const cta = 'h-12 w-full rounded-xl bg-[var(--bk)] text-[var(--bk-ink)] text-[15px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40';
const chip = 'h-10 px-3.5 rounded-full border border-slate-200 bg-white text-[13px] font-medium text-slate-800 inline-flex items-center gap-1.5 hover:bg-slate-50';

const LookIcon = ({ id, className }: { id: IconId; className: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {iconPaths(id).map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
);

type Screen = 'home' | 'when' | 'data';
interface Saved {
  name: string;
  phone: string;
  next?: { start: string; service: string; manage: string }; // the last appointment booked from this phone
}
const memory = {
  read(slug: string): Saved | null {
    try {
      return JSON.parse(localStorage.getItem(`kx-cita-${slug}`) || 'null');
    } catch {
      return null;
    }
  },
  write(slug: string, v: Saved) {
    try {
      localStorage.setItem(`kx-cita-${slug}`, JSON.stringify(v));
    } catch {}
  },
};

// Open now, or when it opens next.
function openState(b: BookingInfo['business'], now = new Date()): { open: boolean; text: string } | null {
  const lp = localParts(now, b.timezone);
  const today = b.closedDates.includes(lp.date) ? [] : b.hours[String(lp.weekday)] || [];
  const current = today.find((r) => r.start <= lp.hhmm && lp.hhmm < r.end);
  if (current) return { open: true, text: `Abierto hasta las ${time12(current.end)}` };
  const later = today.find((r) => r.start > lp.hhmm);
  if (later) return { open: false, text: `Abre hoy a las ${time12(later.start)}` };
  for (let i = 1; i < 8; i++) {
    const p = localParts(new Date(now.getTime() + i * 86400000), b.timezone);
    const r = b.closedDates.includes(p.date) ? undefined : (b.hours[String(p.weekday)] || [])[0];
    if (r) return { open: false, text: `Abre ${i === 1 ? 'mañana' : `el ${DAY_NAMES[p.weekday].toLowerCase()}`} a las ${time12(r.start)}` };
  }
  return null;
}

// `preview`: the editor shows the page inside a phone frame, with the panel's free times; booking is off.
export default function BookingPage({ slug, info, preview = false, slotsUrl, nextUrl }: { slug: string; info: BookingInfo; preview?: boolean; slotsUrl?: (serviceId: string, date: string, staffId: string) => string; nextUrl?: (staffId: string) => string }) {
  const b = info.business;
  const root = useRef<HTMLElement>(null);
  const [screen, setScreen] = useState<Screen>('home');
  const [category, setCategory] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [pick, setPick] = useState<Pick | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', notes: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [done, setDone] = useState<{ start: string; end: string; staffId: string; manage: string | null } | null>(null);
  const [state, setState] = useState<{ open: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [photo, setPhoto] = useState('');
  const [soon, setSoon] = useState<Record<string, { date: string; time: string }> | null>(null); // first free time of each service
  const [allReviews, setAllReviews] = useState(false);
  const [bar, setBar] = useState(false); // phone: "Reservar" once the services are out of sight
  const list = useRef<HTMLElement>(null);

  const toTop = () => {
    if (preview) root.current?.parentElement?.scrollTo({ top: 0 });
    else window.scrollTo({ top: 0 });
  };
  // The phone's back button goes to the previous step, not out of the page.
  const go = (s: Screen) => {
    if (!preview) window.history.pushState({ step: s }, '');
    setScreen(s);
    setError('');
    setTimeout(toTop, 0);
  };
  const back = () => (preview ? (setScreen(screen === 'data' ? 'when' : 'home'), setTimeout(toTop, 0)) : window.history.back());

  useEffect(() => {
    setState(openState(b));
    if (preview) return;
    const m = memory.read(slug);
    if (m) {
      setSaved(m);
      setForm((f) => ({ ...f, name: m.name || '', phone: m.phone || '' }));
    }
    const onPop = (e: PopStateEvent) => setScreen((e.state?.step as Screen) || 'home');
    window.addEventListener('popstate', onPop);
    // Direct links: ?servicio=<id> and ?profesional=<id>.
    const q = new URLSearchParams(window.location.search);
    const person = info.staff.find((p) => p.id === q.get('profesional'));
    const wanted = info.services.find((s) => s.id === q.get('servicio'));
    if (person) setStaffId(person.id);
    if (wanted) {
      setServiceId(wanted.id);
      go('when');
    }
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (screen !== 'home') return;
    let live = true;
    fetch(nextUrl ? nextUrl(staffId) : `/api/public/booking/${slug}/slots?next=1${staffId ? `&staffId=${encodeURIComponent(staffId)}` : ''}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => live && setSoon(d.success ? d.next : null))
      .catch(() => {}); // the page works the same without it
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, staffId, done]);

  useEffect(() => {
    const el = list.current;
    if (preview || screen !== 'home' || !el) return;
    const seen = new IntersectionObserver(([e]) => setBar(!e.isIntersecting && e.boundingClientRect.top < 0));
    seen.observe(el);
    return () => seen.disconnect();
  }, [preview, screen]);

  const toServices = () => list.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  // "hoy, 3:30 pm"
  const soonText = (x: { date: string; time: string }) => {
    const now = localParts(new Date(), b.timezone).date;
    const day = x.date === now ? 'hoy' : x.date === addDays(now, 1) ? 'mañana' : new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${x.date}T12:00:00Z`));
    return `${day}, ${time12(x.time).replace(' a. m.', '\u00a0am').replace(' p. m.', '\u00a0pm')}`; // short: it shares the row with the button
  };

  const choose = (id: string) => (setServiceId(id), setPick(null), go('when'));
  const does = (p: BookingInfo['staff'][number], id: string) => !p.serviceIds.length || p.serviceIds.includes(id);
  const service = info.services.find((s) => s.id === serviceId);
  const person = info.staff.find((p) => p.id === staffId);
  const people = info.staff.filter((p) => does(p, serviceId));
  const categories = useMemo(() => Array.from(new Set(info.services.map((s) => s.category).filter(Boolean))), [info.services]);
  const services = info.services.filter((s) => (!category || s.category === category) && (!person || does(person, s.id)));
  const groups = categories.length && !category ? [...categories, ''].map((c) => ({ name: c || 'Otros', list: services.filter((s) => s.category === c) })).filter((g) => g.list.length) : [{ name: '', list: services }];
  const who = info.staff.find((p) => p.id === (pick?.staffId || staffId));
  const wide = !preview; // the preview is a phone: it ignores the size of the screen around it
  const skin = theme(b);
  const look = lookOf(b.look);

  const url = (date: string) =>
    slotsUrl ? slotsUrl(serviceId, date, staffId) : `/api/public/booking/${slug}/slots?serviceId=${encodeURIComponent(serviceId)}${date ? `&date=${date}` : ''}${staffId ? `&staffId=${encodeURIComponent(staffId)}` : ''}`;

  const book = async (e: React.FormEvent) => {
    e.preventDefault();
    if (preview) return setError('Vista previa: aquí tu cliente agenda su cita.');
    if (!pick || !service) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/public/booking/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId, staffId: pick.staffId, date: pick.date, time: pick.time, ...form }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || 'No pudimos agendar. Inténtalo de nuevo.');
      memory.write(slug, { name: form.name, phone: form.phone, next: d.manage ? { start: d.appointment.start, service: service.name, manage: d.manage } : undefined });
      setDone({ ...d.appointment, manage: d.manage });
      setTimeout(toTop, 0);
    } catch (err: any) {
      setError(err.message);
      // That time was just taken: choose again, with fresh times.
      if (/libre|ocupar/.test(err.message)) {
        setPick(null);
        setReload((n) => n + 1);
        setScreen('when');
      }
    } finally {
      setBusy(false);
    }
  };

  if (done && service) {
    const staff = info.staff.find((p) => p.id === done.staffId);
    const manage = done.manage ? `${window.location.origin}/citas/${slug}/cita?c=${done.manage}` : '';
    const when = formatWhen(done.start, b.timezone);
    return (
      <main ref={root} {...skin} className="bk min-h-screen bg-slate-50 px-5 py-10">
        <div className="max-w-md mx-auto space-y-4">
          <div className="text-center space-y-2">
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-600 text-white flex items-center justify-center">
              <Check className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900">Tu cita quedó agendada</h1>
            <p className="text-[15px] text-slate-600">{b.name} te espera.</p>
          </div>
          <div className={`${box} p-5 space-y-1.5 text-[15px] text-slate-700`}>
            <p className="font-semibold text-slate-900">{service.name}</p>
            <p className="first-letter:uppercase">{when}</p>
            {staff && <p>Con {staff.name}</p>}
            {b.showPrices && <p>{money(service.price)}</p>}
            {b.address && (
              <a href={mapsLink(b.address)} target="_blank" rel="noreferrer" className="flex items-start gap-1.5 underline underline-offset-2 pt-1">
                <MapPin className="w-4 h-4 mt-1 shrink-0" /> {b.address}
              </a>
            )}
          </div>
          {done.manage && (
            <>
              <CalendarButtons title={`${service.name} · ${b.name}`} start={done.start} end={done.end} address={b.address} link={manage} icsUrl={`/api/public/booking/${slug}/cita?c=${done.manage}&ics=1`} />
              <a href={manage} className={cta}>
                Ver, cambiar o cancelar mi cita
              </a>
            </>
          )}
          {b.whatsapp && (
            <a href={`https://wa.me/${b.whatsapp}?text=${encodeURIComponent(`Hola, agendé una cita de ${service.name} para el ${when}.`)}`} className="h-12 rounded-xl border border-slate-200 bg-white text-slate-800 font-semibold inline-flex items-center justify-center gap-2 w-full">
              <MessageCircle className="w-5 h-5 text-emerald-600" /> Escribir por WhatsApp
            </a>
          )}
          {b.policies && <p className="text-[13px] text-slate-500 text-center whitespace-pre-line">{b.policies}</p>}
        </div>
      </main>
    );
  }

  const Summary = () => (
    <div className="space-y-1 text-[14px] text-slate-700">
      <p className="font-semibold text-slate-900 text-[15px]">{service?.name}</p>
      <p>
        {duration(service?.durationMin || 0)}
        {b.showPrices && ` · ${money(service?.price || 0)}`}
      </p>
      {pick ? (
        <p>
          <span className="inline-block first-letter:uppercase">{dayText(pick.date)}</span>, {time12(pick.time)}
        </p>
      ) : (
        <p className="text-slate-500">Elige el día y la hora</p>
      )}
      {(pick || staffId) && who && <p>Con {who.name}</p>}
    </div>
  );

  // ---------- steps 2 and 3 ----------
  if (screen !== 'home' && service) {
    return (
      <main ref={root} {...skin} className={`bk ${preview ? 'min-h-full' : 'min-h-screen'} bg-slate-50 flex flex-col`}>
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
          <div className={`${wide ? 'lg:max-w-5xl' : ''} max-w-xl mx-auto px-3 h-14 flex items-center gap-2`}>
            <button type="button" onClick={back} className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-slate-100" aria-label="Volver">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-slate-900 truncate">{screen === 'when' ? 'Elige el día y la hora' : 'Tus datos'}</p>
              <p className="text-[12px] text-slate-500 truncate">
                {b.name} · {service.name}
              </p>
            </div>
          </div>
        </header>
        <div className={`flex-1 w-full max-w-xl mx-auto px-5 py-6 ${wide ? 'lg:max-w-5xl lg:grid lg:grid-cols-[1fr_320px] lg:gap-8 lg:items-start' : ''}`}>
          <div className="space-y-6">
            {screen === 'when' && (
              <>
                {error && <p className="rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{error}</p>}
                {people.length > 1 && (
                  <div className="space-y-2">
                    <h2 className="text-[15px] font-semibold text-slate-900">¿Con quién?</h2>
                    <div className="flex gap-2 overflow-x-auto -mx-5 px-5 py-1">
                      {[{ id: '', name: 'Cualquiera', role: 'Primer cupo', photo: '' }, ...people].map((p) => (
                        <button
                          key={p.id || 'any'}
                          type="button"
                          aria-pressed={staffId === p.id}
                          onClick={() => (setStaffId(p.id), setPick(null))}
                          className={`shrink-0 w-28 rounded-2xl border bg-white p-3 flex flex-col items-center text-center gap-1.5 ${staffId === p.id ? 'border-[var(--bk)] ring-1 ring-[var(--bk)]' : 'border-slate-200'}`}
                        >
                          {p.id ? (
                            <Avatar name={p.name} photo={p.photo} />
                          ) : (
                            <span className="w-12 h-12 rounded-full bg-[var(--bk-soft)] flex items-center justify-center">
                              <Users className="w-5 h-5 text-slate-700" />
                            </span>
                          )}
                          <span className="w-full text-[13px] leading-tight font-medium text-slate-900 line-clamp-2 break-words">{p.name}</span>
                          {p.role && <span className="w-full text-[12px] text-slate-500 truncate">{p.role}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <SlotChooser key={`${serviceId}|${staffId}`} url={url} timezone={b.timezone} maxDaysAhead={b.maxDaysAhead} value={pick} onPick={setPick} reload={reload} />
              </>
            )}
            {screen === 'data' && (
              <form id="datos" onSubmit={book} className="space-y-4">
                <div className={`${box} p-4 ${wide ? 'lg:hidden' : ''}`}>
                  <Summary />
                </div>
                <label className="block space-y-1.5">
                  <span className="text-[14px] font-medium text-slate-800">Nombre y apellido</span>
                  <input className={field} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-[14px] font-medium text-slate-800">Celular con WhatsApp</span>
                  <input className={field} inputMode="tel" autoComplete="tel" placeholder="300 123 4567" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  <span className="block text-[13px] text-slate-500">Ahí te confirmamos y te recordamos la cita.</span>
                </label>
                <label className="block space-y-1.5">
                  <span className="text-[14px] font-medium text-slate-800">¿Algo que debamos saber? (opcional)</span>
                  <textarea className={`${field} h-20 py-3`} maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </label>
                <input className="hidden" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} aria-hidden="true" />
                {b.policies && <p className="text-[13px] text-slate-500 whitespace-pre-line">{b.policies}</p>}
                {error && <p className="rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{error}</p>}
              </form>
            )}
          </div>
          {wide && (
            <aside className={`hidden lg:block sticky top-20 ${box} p-5 space-y-4`}>
              <Summary />
              {screen === 'when' ? (
                <button type="button" disabled={!pick} onClick={() => go('data')} className={cta}>
                  Continuar
                </button>
              ) : (
                <button form="datos" disabled={busy || !form.name.trim() || !form.phone.trim()} className={cta}>
                  {busy && <Loader2 className="w-5 h-5 animate-spin" />} Agendar cita
                </button>
              )}
            </aside>
          )}
        </div>
        <div className={`sticky bottom-0 z-20 bg-white border-t border-slate-200 px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] ${wide ? 'lg:hidden' : ''}`}>
          <div className="max-w-xl mx-auto">
            {screen === 'when' ? (
              <button type="button" disabled={!pick} onClick={() => go('data')} className={cta}>
                {pick ? `Continuar · ${time12(pick.time)}` : 'Elige una hora'}
              </button>
            ) : (
              <button form="datos" disabled={busy || !form.name.trim() || !form.phone.trim()} className={cta}>
                {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <CalendarCheck2 className="w-5 h-5" />} Agendar cita
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  // ---------- home ----------
  const next = saved?.next && new Date(saved.next.start).getTime() > Date.now() ? saved.next : null;
  const today = state ? localParts(new Date(), b.timezone).weekday : -1;
  const center = b.header === 'center';
  const hero = b.header === 'hero';
  // Without a photo: the business's color with the drawings of its design.
  const cover = b.cover ? `url("${b.cover}")` : look.id === 'simple' ? '' : patternUrl(look, (skin.style as Record<string, string>)['--bk-ink'], hero ? 0.3 : 0.45);
  const logo = (size: string, border = '') => (
    <span className={`block ${size} ${border} shrink-0 bg-white overflow-hidden`}>
      {b.logo ? <img src={b.logo} alt="" className="w-full h-full object-cover" /> : <span className="w-full h-full flex items-center justify-center text-3xl font-bold bg-[var(--bk)] text-[var(--bk-ink)]">{look.id === 'simple' ? b.name.trim().charAt(0).toUpperCase() : <LookIcon id={look.icons[0]} className="w-1/2 h-1/2" />}</span>}
    </span>
  );
  const facts = (
    <>
      {state && (
        <p className={`text-[14px] text-slate-600 flex items-center gap-2 ${center ? 'justify-center' : ''}`}>
          <span className={`w-2 h-2 rounded-full ${state.open ? 'bg-emerald-500' : 'bg-slate-400'}`} /> {state.text}
        </p>
      )}
      {info.reviews && (
        <a href="#opiniones" onClick={(e) => (e.preventDefault(), root.current?.querySelector('#opiniones')?.scrollIntoView({ block: 'start' }))} className="inline-flex items-center gap-1.5 text-[14px] text-slate-700">
          <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
          <span className="font-semibold text-slate-900">{info.reviews.average.toLocaleString('es-CO', { minimumFractionDigits: 1 })}</span>
          <span className="underline underline-offset-2">
            {info.reviews.count} {info.reviews.count === 1 ? 'opinión' : 'opiniones'}
          </span>
        </a>
      )}
    </>
  );
  return (
    <main ref={root} {...skin} className={`bk ${preview ? 'min-h-full' : 'min-h-screen'} bg-slate-50`}>
      {hero ? (
        <div className={`bk-hero relative bg-cover bg-center bg-[var(--bk)] ${wide ? 'sm:min-h-[380px]' : ''} min-h-[300px] flex items-end`} style={{ backgroundImage: `linear-gradient(to top, rgba(8,10,14,.88), rgba(8,10,14,.35) 60%, rgba(8,10,14,.15))${cover ? `, ${cover}` : ''}`, ...(b.cover ? {} : { backgroundSize: 'auto' }) }}>
          <div className={`w-full max-w-xl mx-auto px-5 pb-6 pt-16 flex items-end gap-4 text-white ${wide ? 'lg:max-w-5xl' : ''}`}>
            {(b.logo || look.id !== 'simple') && logo('w-16 h-16 rounded-2xl')}
            <div className="min-w-0 space-y-1.5">
              <h1 className={`bk-title text-[30px] leading-[1.08] font-bold break-words ${wide ? 'sm:text-[44px]' : ''}`}>{b.name}</h1>
              {facts}
            </div>
          </div>
        </div>
      ) : (
        <div className={`h-32 bg-cover bg-center bg-[var(--bk)] ${wide ? 'sm:h-56 lg:h-72' : ''}`} style={cover ? { backgroundImage: cover, ...(b.cover ? {} : { backgroundSize: 'auto' }) } : undefined} />
      )}
      <div className={`max-w-xl mx-auto px-5 ${wide ? 'pb-28 lg:pb-10 lg:max-w-5xl' : 'pb-10'}`}>
        <header className={`${hero ? 'pt-5' : '-mt-12'} space-y-3 ${center ? 'flex flex-col items-center text-center' : ''}`}>
          {!hero && logo('w-24 h-24 rounded-3xl', 'border-4 border-slate-50')}
          <div className="space-y-1">
            {!hero && (
              <>
                <h1 className="bk-title text-[26px] leading-tight font-bold text-slate-900">{b.name}</h1>
                {facts}
              </>
            )}
            {b.intro && <p className="text-[15px] text-slate-700 max-w-prose">{b.intro}</p>}
            {b.loyalty && (
              <p className={`text-[14px] font-medium text-slate-800 flex items-start gap-2 ${center ? 'justify-center' : ''}`}>
                <Gift className="w-4 h-4 mt-0.5 shrink-0" /> {b.loyalty}
              </p>
            )}
          </div>
          <div className={`flex flex-wrap gap-2 ${center ? 'justify-center' : ''}`}>
            {b.address && (
              <a className={chip} href={mapsLink(b.address)} target="_blank" rel="noreferrer">
                <MapPin className="w-4 h-4" /> Mapa
              </a>
            )}
            {b.whatsapp && (
              <a className={chip} href={`https://wa.me/${b.whatsapp}`} target="_blank" rel="noreferrer">
                <MessageCircle className="w-4 h-4" /> WhatsApp
              </a>
            )}
            {b.instagram && (
              <a className={chip} href={`https://www.instagram.com/${b.instagram}`} target="_blank" rel="noreferrer">
                <Instagram className="w-4 h-4" /> Instagram
              </a>
            )}
          </div>
        </header>

        {next && (
          <a href={`/citas/${slug}/cita?c=${next.manage}`} className={`${box} mt-5 p-4 flex items-center gap-3 border-[var(--bk)]`}>
            <CalendarCheck2 className="w-6 h-6 shrink-0 text-slate-800" />
            <span className="min-w-0 flex-1 text-[14px]">
              <span className="block font-semibold text-slate-900">Tu próxima cita: {next.service}</span>
              <span className="block text-slate-600 first-letter:uppercase">{formatWhen(next.start, b.timezone)}</span>
            </span>
            <ChevronRight className="w-5 h-5 text-slate-500 shrink-0" />
          </a>
        )}

        <div className={`mt-7 space-y-8 ${wide ? 'lg:space-y-0 lg:grid lg:grid-cols-[1fr_320px] lg:gap-8 lg:items-start' : ''}`}>
          <div className="space-y-8 min-w-0">
            <section ref={list} className="space-y-3 scroll-mt-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-slate-900">Elige tu servicio</h2>
                {person && (
                  <button type="button" onClick={() => setStaffId('')} className={`${chip} h-9`}>
                    Con {person.name} <X className="w-3.5 h-3.5" aria-label="Quitar" />
                  </button>
                )}
              </div>
              {categories.length > 1 && (
                <div className="flex gap-2 overflow-x-auto -mx-5 px-5 pb-1">
                  {['', ...categories].map((c) => (
                    <button key={c || 'all'} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={`shrink-0 h-10 px-4 rounded-full border text-[14px] font-medium ${category === c ? 'bg-[var(--bk)] border-[var(--bk)] text-[var(--bk-ink)]' : 'bg-white border-slate-200 text-slate-700'}`}>
                      {c || 'Todos'}
                    </button>
                  ))}
                </div>
              )}
              {groups.map((g) => (
                <div key={g.name || 'all'} className="space-y-2">
                  {g.name && <h3 className="text-[14px] font-medium text-slate-600 pt-1">{g.name}</h3>}
                  {b.list === 'cards' ? (
                    <div className={`grid grid-cols-2 gap-3 ${wide ? 'sm:grid-cols-3' : ''}`}>
                      {g.list.map((s, i) => (
                        <button key={s.id} type="button" onClick={() => choose(s.id)} className={`${box} overflow-hidden text-left flex flex-col hover:border-[var(--bk)]`}>
                          {s.photo ? (
                            <img src={s.photo} alt="" loading="lazy" className="w-full aspect-[4/3] object-cover bg-slate-100" />
                          ) : (
                            <span className="w-full aspect-[4/3] bg-[var(--bk-soft)] text-slate-800 flex items-center justify-center">
                              <LookIcon id={look.icons[i % look.icons.length]} className="w-12 h-12" />
                            </span>
                          )}
                          <span className="flex-1 p-3 flex flex-col gap-1">
                            <span className="text-[15px] leading-snug font-semibold text-slate-900 break-words">{s.name}</span>
                            <span className="text-[13px] text-slate-600">{duration(s.durationMin)}</span>
                            {b.showPrices && <span className="text-[14px] font-semibold text-slate-900">{money(s.price)}</span>}
                            {soon && <span className="text-[13px] text-slate-600">{soon[s.id] ? <>Cupo <span className="font-medium text-emerald-700">{soonText(soon[s.id])}</span></> : 'Sin cupos por ahora'}</span>}
                            <span className="mt-auto pt-2 block">
                              <span className="h-9 rounded-full bg-[var(--bk)] text-[var(--bk-ink)] text-[13px] font-semibold flex items-center justify-center">Reservar</span>
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                  <div className={`${box} divide-y divide-slate-100 overflow-hidden`}>
                    {g.list.map((s) => (
                      <button key={s.id} type="button" onClick={() => choose(s.id)} className="w-full text-left p-4 flex items-center gap-3 hover:bg-slate-50">
                        {s.photo && <img src={s.photo} alt="" loading="lazy" className="w-14 h-14 rounded-xl object-cover shrink-0 bg-slate-100" />}
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-semibold text-slate-900">{s.name}</span>
                          {s.description && <span className="block text-[13px] text-slate-600 line-clamp-2">{s.description}</span>}
                          <span className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px] text-slate-600">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" /> {duration(s.durationMin)}
                            </span>
                            {b.showPrices && <span className="font-semibold text-slate-900">{money(s.price)}</span>}
                          </span>
                          {soon && <span className="mt-1 block text-[13px] text-slate-600">{soon[s.id] ? <>Cupo <span className="font-medium text-emerald-700">{soonText(soon[s.id])}</span></> : 'Sin cupos por ahora'}</span>}
                        </span>
                        <span className="shrink-0 h-9 px-3.5 rounded-full bg-[var(--bk)] text-[var(--bk-ink)] text-[13px] font-semibold inline-flex items-center">Reservar</span>
                      </button>
                    ))}
                  </div>
                  )}
                </div>
              ))}
              {!services.length && <p className="text-sm text-slate-600">{person ? `${person.name} no tiene servicios en esta lista.` : 'Este negocio aún no tiene servicios para agendar.'}</p>}
            </section>
            {info.staff.length > 1 && info.staff.some((p) => p.photo || p.role) && (
              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">Equipo</h2>
                <div className="flex gap-4 overflow-x-auto -mx-5 px-5 py-1">
                  {info.staff.map((p) => (
                    <button key={p.id} type="button" aria-pressed={staffId === p.id} onClick={() => (setStaffId(staffId === p.id ? '' : p.id), toServices())} className="shrink-0 w-20 flex flex-col items-center text-center gap-1">
                      <span className={`rounded-full p-0.5 ring-2 ${staffId === p.id ? 'ring-[var(--bk)]' : 'ring-transparent'}`}>
                        <Avatar name={p.name} photo={p.photo} size="w-16 h-16 text-xl" />
                      </span>
                      <span className="w-full text-[13px] leading-tight font-medium text-slate-900 line-clamp-2 break-words">{p.name}</span>
                      {p.role && <span className="w-full text-[12px] text-slate-500 truncate">{p.role}</span>}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {b.photos.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">Fotos</h2>
                <div className={`flex gap-2 overflow-x-auto -mx-5 px-5 pb-1 ${wide ? 'lg:mx-0 lg:px-0 lg:grid lg:grid-cols-4 lg:overflow-visible' : ''}`}>
                  {b.photos.map((p, i) => (
                    <button key={p} type="button" onClick={() => setPhoto(p)} className="shrink-0" aria-label={`Ver foto ${i + 1}`}>
                      <img src={p} alt="" loading="lazy" className={`w-36 h-36 rounded-2xl object-cover bg-slate-200 ${wide ? 'lg:w-full lg:h-auto lg:aspect-square' : ''}`} />
                    </button>
                  ))}
                </div>
              </section>
            )}
            {info.reviews && (
              <section id="opiniones" className="space-y-3 scroll-mt-4">
                <h2 className="text-lg font-semibold text-slate-900">Opiniones</h2>
                <div className="flex items-center gap-3">
                  <span className="text-3xl font-bold text-slate-900">{info.reviews.average.toLocaleString('es-CO', { minimumFractionDigits: 1 })}</span>
                  <span className="text-[13px] text-slate-600">
                    <Stars value={info.reviews.average} />
                    <span className="block">
                      {info.reviews.count} {info.reviews.count === 1 ? 'cliente que asistió' : 'clientes que asistieron'}
                    </span>
                  </span>
                </div>
                {info.reviews.list.length > 0 && (
                  <div className={`${box} divide-y divide-slate-100`}>
                    {info.reviews.list.slice(0, allReviews ? undefined : 3).map((x, i) => (
                      <div key={i} className="p-4 space-y-1">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-[14px] font-semibold text-slate-900 truncate">{x.name}</p>
                          <Stars value={x.stars} />
                        </div>
                        <p className="text-[14px] text-slate-700 whitespace-pre-line break-words">{x.text}</p>
                        <p className="text-[12px] text-slate-500">
                          {[x.service, new Intl.DateTimeFormat('es-CO', { timeZone: b.timezone, month: 'long', year: 'numeric' }).format(new Date(x.at))].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                {!allReviews && info.reviews.list.length > 3 && (
                  <button type="button" onClick={() => setAllReviews(true)} className={chip}>
                    Ver más opiniones
                  </button>
                )}
              </section>
            )}
          </div>

          <aside className="space-y-4">
            {Object.keys(b.hours).length > 0 && (
              <section className={`${box} p-5`}>
                <h2 className="text-[15px] font-semibold text-slate-900 mb-2">Horario</h2>
                <dl className="text-[14px]">
                  {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                    <div key={d} className={`flex justify-between gap-3 py-1 ${d === today ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
                      <dt>{DAY_NAMES[d]}</dt>
                      <dd className="text-right tabular-nums">
                        {b.hours[String(d)]
                          ? b.hours[String(d)].map((r) => (
                              <span key={r.start} className="block whitespace-nowrap">
                                {time12(r.start)} a {time12(r.end)}
                              </span>
                            ))
                          : 'Cerrado'}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
            {b.address && (
              <section className={`${box} p-5 text-[14px] text-slate-700`}>
                <h2 className="text-[15px] font-semibold text-slate-900 mb-1">Dirección</h2>
                {b.address}
              </section>
            )}
            {b.policies && (
              <section className={`${box} p-5 text-[14px] text-slate-700 whitespace-pre-line`}>
                <h2 className="text-[15px] font-semibold text-slate-900 mb-1">Antes de reservar</h2>
                {b.policies}
              </section>
            )}
          </aside>
        </div>
        <p className="text-center text-[12px] text-slate-500 pt-8">
          Reservas con{' '}
          <a href="/" className="underline">
            Konnexa
          </a>
        </p>
      </div>
      {bar && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-20 bg-white border-t border-slate-200 px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
          <button type="button" onClick={toServices} className={`${cta} max-w-xl mx-auto`}>
            <CalendarCheck2 className="w-5 h-5" /> Reservar cita
          </button>
        </div>
      )}
      {photo && (
        <button type="button" onClick={() => setPhoto('')} className={`${preview ? 'absolute' : 'fixed'} inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4`} aria-label="Cerrar foto">
          <img src={photo} alt="" className="max-w-full max-h-full rounded-2xl" />
        </button>
      )}
    </main>
  );
}
