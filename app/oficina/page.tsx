'use client';

// Oficina: the team and the AI working, live, as an isometric 3D office. Refreshes every 10 s while visible.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Bot, Check, ChevronDown, Expand, Loader2, MessageCircle, Minimize, X } from 'lucide-react';
import RetroWindow from '@/components/office/RetroWindow';
import Sidebar from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import StorePicker, { useInboxStores } from '@/components/crm/StorePicker';
import { ago } from '@/lib/home';
import { waitLevel, type OfficeData, type WaitLevel } from '@/lib/office';
import type { OfficeSceneProps, SceneCustomer, ScenePerson } from '@/components/office/OfficeScene';

// The 3D part loads only on this page (and only in the browser).
const OfficeScene = dynamic(() => import('@/components/office/OfficeScene'), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 flex items-center justify-center text-slate-500">
      <Loader2 className="w-6 h-6 animate-spin" />
    </div>
  ),
});

const POLL_MS = 10_000;
const SHIRTS = ['#3b82f6', '#10b981', '#8b5cf6', '#ef4444', '#f59e0b', '#14b8a6', '#ec4899', '#6366f1'];
const shirtOf = (k: string) => {
  let h = 0;
  for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
  return SHIRTS[h % SHIRTS.length];
};
// Same rule as moodOf in the scene (kept here so the page doesn't load the 3D code to know the colors).
const moodNow = (): OfficeSceneProps['mood'] => {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Bogota', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  return h >= 19 || h < 6 ? 'night' : h >= 17 ? 'evening' : 'day';
};
const MOOD_BG = { day: '#cbd5e1', evening: '#e8b896', night: '#111827' };
const PIXEL_KEY = 'kx_office_pixel';
const HISTORY = 60; // samples kept for the control panel chart (10 min at one every 10 s)
const DOT: Record<WaitLevel, string> = { ok: 'bg-emerald-500', warn: 'bg-amber-500', late: 'bg-red-500', stale: 'bg-slate-400' };

type Waiting = OfficeData['waiting'][number] & { org: string; store: string; level: WaitLevel };
type TeamPerson = ScenePerson & { stores: string[] };

export default function OficinaPage() {
  const router = useRouter();
  const { stores, chosen, sel } = useInboxStores();
  const [parts, setParts] = useState<OfficeData[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [mood, setMood] = useState<OfficeSceneProps['mood']>('day');
  const [personKey, setPersonKey] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // waiting key being changed
  const [showStale, setShowStale] = useState(false);
  const [pixel, setPixel] = useState(true);
  const [history, setHistory] = useState<{ waiting: number; ai: number }[]>([]);
  const [ai, setAi] = useState<{ problem: string | null; left: number | null; month: number; planLeft: number | null } | null>(null);
  const seenWaiting = useRef<Set<string> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const multi = (stores?.length || 0) > 1;
  const targets = useMemo(() => (!stores ? null : stores.length ? (chosen || []).map((s) => ({ id: s.id, current: s.current })) : [{ id: '', current: true }]), [stores, chosen]);
  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  const load = useCallback(async () => {
    const list = targetsRef.current;
    if (!list) return;
    const results = await Promise.allSettled(
      list.map((s) =>
        fetch('/api/office', { cache: 'no-store', headers: s.current ? {} : { 'x-kx-org': s.id } })
          .then((r) => r.json())
          .then((d) => {
            if (!d.success) throw new Error(d.error || 'Error');
            return d as OfficeData;
          }),
      ),
    );
    if (targetsRef.current !== list) return;
    const okParts = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const fail = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    setParts(okParts);
    setError(fail ? fail.reason?.message || 'No se pudo cargar una tienda.' : null);
    setNow(Date.now());
    setMood(moodNow());
  }, []);

  useEffect(() => {
    if (!targets) return;
    seenWaiting.current = null;
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), POLL_MS);
    return () => clearInterval(t);
  }, [targets, load]);

  useEffect(() => {
    try {
      if (localStorage.getItem(PIXEL_KEY) === '0') setPixel(false);
    } catch {}
  }, []);
  const togglePixel = () => {
    setPixel((v) => {
      try {
        localStorage.setItem(PIXEL_KEY, v ? '0' : '1');
      } catch {}
      return !v;
    });
  };
  // Claude credit for the control panel (every 3 min).
  useEffect(() => {
    const get = () =>
      fetch('/api/ai-status', { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => d.success && setAi({ problem: d.health?.problem || null, left: d.spend?.left ?? null, month: d.spend?.month || 0, planLeft: d.own ? null : d.plan?.left ?? null }))
        .catch(() => {});
    get();
    const t = setInterval(() => document.visibilityState === 'visible' && get(), 180_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.());

  // Everyone together (a person in several stores shows once).
  const view = useMemo(() => {
    if (!parts) return null;
    const people = new Map<string, TeamPerson>();
    for (const p of parts)
      for (const x of p.people) {
        const k = x.name.trim().toLowerCase();
        const cur = people.get(k);
        if (cur) {
          cur.online ||= x.online;
          cur.typing ||= x.typing;
          cur.onChat ||= x.onChat;
          cur.assigned += x.assigned;
          cur.stores.push(p.store.name);
        } else people.set(k, { key: k, name: x.name, online: x.online, typing: x.typing, onChat: x.onChat, assigned: x.assigned, available: x.available, color: shirtOf(k), stores: [p.store.name] });
      }
    // Connected people first, so they get the desks.
    const team = Array.from(people.values()).sort((a, b) => Number(b.online) - Number(a.online) || b.assigned - a.assigned);
    const robots = parts.flatMap((p) => p.ai.names.map((n, i) => ({ key: `${p.store.id}|${i}`, label: multi ? `${n} · ${p.store.name}` : n })));
    const waitingAll: Waiting[] = parts
      .flatMap((p) => p.waiting.map((w) => ({ ...w, org: p.store.id, store: p.store.name, level: waitLevel(w.since, now) })))
      .sort((a, b) => String(a.since || '').localeCompare(String(b.since || '')));
    return {
      team,
      robots,
      aiOn: parts.some((p) => p.bot.enabled),
      aiTotal: parts.reduce((n, p) => n + p.ai.active, 0),
      waitingAll,
      waiting: waitingAll.filter((w) => w.level !== 'stale'),
      stale: waitingAll.filter((w) => w.level === 'stale'),
      today: parts.reduce((t, p) => ({ chats: t.chats + (p.today?.chats || 0), orders: t.orders + (p.today?.orders || 0), confirmed: t.confirmed + (p.today?.confirmed || 0) }), { chats: 0, orders: 0, confirmed: 0 }),
    };
  }, [parts, multi, now]);

  // Customers just handed over walk from the AI zone to the lounge (not on the first load). Customers waiting for
  // days stay in the list only: the lounge is for the ones that still matter.
  const customers: SceneCustomer[] = useMemo(() => {
    if (!view) return [];
    const first = seenWaiting.current === null;
    const known = seenWaiting.current || new Set<string>();
    const list = view.waiting.map((w) => {
      const key = `${w.org}|${w.id}`;
      return { key, name: w.name, wait: w.since ? ago(w.since, now) : '', isNew: !first && !known.has(key), level: w.level };
    });
    seenWaiting.current = new Set(list.map((c) => c.key));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useEffect(() => {
    if (view) setHistory((h) => [...h, { waiting: view.waiting.length, ai: view.aiOn ? view.aiTotal : 0 }].slice(-HISTORY));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // The tab shows how many wait: "(3) Oficina".
  useEffect(() => {
    const n = view?.waiting.length || 0;
    const before = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = n ? `(${n}) ${before}` : before;
    return () => {
      document.title = document.title.replace(/^\(\d+\)\s*/, '');
    };
  }, [view?.waiting.length]);

  const split = (key: string) => {
    const i = key.indexOf('|');
    return { org: key.slice(0, i), id: key.slice(i + 1) };
  };
  const openCustomer = (key: string) => {
    const { org, id } = split(key);
    router.push(`/crm?c=${encodeURIComponent(id)}${org ? `&org=${encodeURIComponent(org)}` : ''}`);
  };
  const orgHeaders = (org: string): Record<string, string> => {
    const t = targetsRef.current?.find((x) => x.id === org);
    return t && !t.current ? { 'x-kx-org': org } : {};
  };
  // "Devolver a la IA" (the assistant answers again) or "Ya se atendió" (taken by a person: leaves the lounge).
  const act = async (keys: string[], action: 'resume' | 'pause') => {
    setBusy(keys.length > 1 ? 'all' : keys[0]);
    try {
      for (const key of keys) {
        const { org, id } = split(key);
        const r = await fetch(`/api/whatsapp/conversations/${encodeURIComponent(id)}/bot`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...orgHeaders(org) }, body: JSON.stringify({ action }) });
        const d = await r.json().catch(() => ({}));
        if (!d.success) throw new Error(d.error || 'No se pudo cambiar el chat.');
      }
      await load();
    } catch (e: any) {
      setError(e?.message || 'No se pudo cambiar el chat.');
    } finally {
      setBusy(null);
    }
  };

  const sceneProps: OfficeSceneProps | null = view
    ? {
        people: view.team,
        robots: view.robots,
        aiOn: view.aiOn,
        aiTotal: view.aiTotal,
        customers: customers.slice(0, 6),
        extraWaiting: Math.max(0, customers.length - 6),
        mood,
        pixel,
        onOpenCustomer: openCustomer,
        onOpenPerson: setPersonKey,
        onOpenAi: () => router.push('/automations#asistente'),
      }
    : null;
  const online = view?.team.filter((p) => p.online).length || 0;
  const person = view?.team.find((p) => p.key === personKey) || null;

  // "Activity" terminal: what each one is doing right now.
  const activity = useMemo(() => {
    if (!view) return [];
    const lines: { who: string; what: string; cls: string }[] = [];
    for (const p of view.team.filter((x) => x.online))
      lines.push({ who: p.name.split(/\s+/)[0], what: p.typing ? `escribiendo a ${p.onChat || 'un cliente'}…` : p.onChat ? `en chat con ${p.onChat}…` : p.available ? 'disponible.' : 'no recibe chats nuevos.', cls: 'text-yellow-300' });
    if (view.aiOn) for (const r of view.robots.slice(0, 3)) lines.push({ who: 'IA', what: `respondiendo a ${r.label}…`, cls: 'text-cyan-300' });
    if (!view.aiOn) lines.push({ who: 'IA', what: 'apagada.', cls: 'text-slate-400' });
    for (const w of view.waiting.slice(0, 3)) lines.push({ who: 'Sala', what: `${w.name} espera ${w.since ? ago(w.since, now) : ''}.`, cls: w.level === 'late' ? 'text-red-400' : 'text-amber-300' });
    return lines.slice(0, 7);
  }, [view, now]);
  const chart = (key: 'waiting' | 'ai') => {
    const max = Math.max(3, ...history.map((h) => Math.max(h.waiting, h.ai)));
    return history.map((h, i) => `${(i / Math.max(1, HISTORY - 1)) * 200},${58 - (h[key] / max) * 52}`).join(' ');
  };
  const aiLine = !ai
    ? null
    : ai.problem
      ? { text: ai.problem === 'no_credit' ? 'SIN CRÉDITO' : 'REVISAR CLAVE', cls: 'text-red-400 animate-pulse' }
      : ai.planLeft != null
        ? { text: `${ai.planLeft} RESPUESTAS`, cls: ai.planLeft <= 30 ? 'text-amber-300' : 'text-emerald-400' }
        : ai.left != null
          ? { text: `US$${ai.left.toFixed(2)}`, cls: ai.left <= 2 ? 'text-amber-300' : 'text-emerald-400' }
          : { text: `US$${ai.month.toFixed(2)} ESTE MES`, cls: 'text-emerald-400' };

  const waitingRow = (w: Waiting) => {
    const key = `${w.org}|${w.id}`;
    return (
      <li key={key} className="group rounded-xl px-2 py-2 hover:bg-slate-50">
        <button onClick={() => openCustomer(key)} className="w-full text-left">
          <p className="text-[13px] font-medium text-slate-800 truncate flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full shrink-0 ${DOT[w.level]}`} />
            <span className="truncate">{w.name}</span>
            <span className={`font-normal shrink-0 ${w.level === 'late' ? 'text-red-600' : 'text-slate-400'}`}>· {w.since ? ago(w.since, now) : ''}</span>
          </p>
          <p className="text-[11px] text-slate-500 truncate pl-3.5">
            {multi ? `${w.store} · ` : ''}
            {w.note || 'La IA pidió una persona'}
          </p>
        </button>
        <div className="mt-1.5 pl-3.5 flex gap-1.5">
          <button onClick={() => openCustomer(key)} className="h-7 px-2.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold inline-flex items-center gap-1">
            <MessageCircle className="w-3.5 h-3.5" /> Atender
          </button>
          <button disabled={!!busy} onClick={() => act([key], 'resume')} title="La IA vuelve a responder este chat" className="h-7 px-2.5 rounded-lg border border-violet-200 text-violet-700 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-violet-50 disabled:opacity-50">
            {busy === key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />} A la IA
          </button>
          <button disabled={!!busy} onClick={() => act([key], 'pause')} title="Ya se atendió: sale de la sala de espera" aria-label="Ya se atendió" className="h-7 w-7 rounded-lg border border-slate-200 text-slate-600 inline-flex items-center justify-center hover:bg-white disabled:opacity-50">
            <Check className="w-3.5 h-3.5" />
          </button>
        </div>
      </li>
    );
  };

  return (
    <div className="flex h-[calc(100dvh-64px-env(safe-area-inset-bottom))] lg:h-screen bg-slate-50 overflow-hidden">
      <Sidebar onOpenWizard={() => {}} />
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <Header title="Oficina" onOpenWizard={() => {}} />
        <main className="flex-1 min-h-0 p-3 md:p-4 flex flex-col gap-3 overflow-y-auto xl:overflow-hidden">
          <div className="flex flex-wrap items-center gap-2">
            {stores && multi && <StorePicker stores={stores} sel={sel} />}
            <p className="text-sm text-slate-500 mr-auto">Tu equipo y la IA trabajando, en vivo. Toca a un cliente que espera para atenderlo.</p>
            <button onClick={togglePixel} title="Cambiar el estilo de la oficina" className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 font-mono">
              {pixel ? '▦ Pixel' : '◇ Suave'}
            </button>
            <button onClick={toggleFull} className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5">
              {full ? <Minimize className="w-4 h-4" /> : <Expand className="w-4 h-4" />} {full ? 'Salir' : 'Pantalla completa'}
            </button>
          </div>
          {error && (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2 flex items-center gap-2">
              <span className="flex-1">{error}</span>
              <button onClick={() => setError(null)} aria-label="Cerrar">
                <X className="w-4 h-4" />
              </button>
            </p>
          )}

          {/* Today, in numbers */}
          {view && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {[
                { label: 'Esperan a una persona', value: view.waiting.length, sub: view.waiting.some((w) => w.level === 'late') ? 'Hay clientes esperando más de 1 hora' : 'Atiéndelos desde la lista', tone: view.waiting.some((w) => w.level === 'late') ? 'text-red-600' : view.waiting.length ? 'text-amber-600' : 'text-emerald-600' },
                { label: 'IA conversando', value: view.aiOn ? view.aiTotal : '—', sub: view.aiOn ? 'Chats con mensajes en los últimos 30 min' : 'El asistente está apagado', tone: 'text-violet-700' },
                { label: 'Equipo conectado', value: `${online}/${view.team.length}`, sub: `${view.team.filter((p) => p.typing).length} escribiendo ahora`, tone: 'text-slate-900' },
                { label: 'Hoy', value: `${view.today.orders} pedidos`, sub: `${view.today.confirmed} confirmados · ${view.today.chats} clientes escribieron`, tone: 'text-slate-900' },
              ].map((k) => (
                <div key={k.label} className="bg-white rounded-2xl border border-slate-200 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{k.label}</p>
                  <p className={`text-xl font-bold mt-0.5 ${k.tone}`}>{k.value}</p>
                  <p className="text-[11px] text-slate-500 line-clamp-2 sm:truncate">{k.sub}</p>
                </div>
              ))}
            </div>
          )}

          <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-3">
            <div ref={box} className="relative h-[46vh] sm:h-[58vh] min-h-[300px] xl:h-auto rounded-2xl overflow-hidden border border-slate-200 transition-colors" style={{ background: MOOD_BG[mood] }}>
              {sceneProps ? <OfficeScene {...sceneProps} /> : <div className="absolute inset-0 flex items-center justify-center text-slate-500"><Loader2 className="w-6 h-6 animate-spin" /></div>}
              {view && (
                <RetroWindow title="Actividad" className="absolute right-3 top-3 z-30 w-[300px] max-w-[calc(100%-24px)] hidden sm:block">
                  {activity.map((l, k) => (
                    <p key={k} className="truncate">
                      <span className={l.cls}>{l.who}:</span> <span className="text-slate-100">{l.what}</span>
                    </p>
                  ))}
                  {!activity.length && <p className="text-slate-400">Sin movimiento por ahora…</p>}
                </RetroWindow>
              )}
              {view && (
                <RetroWindow title="Tablero de control" className="absolute left-3 bottom-3 z-30 w-[240px] hidden sm:block">
                  <svg viewBox="0 0 200 60" className="w-full h-14 border-l border-b border-slate-500">
                    {history.length < 2 && (
                      <text x="100" y="34" textAnchor="middle" fill="#64748b" fontSize="11" fontFamily="monospace">
                        Juntando datos…
                      </text>
                    )}
                    <polyline points={chart('ai')} fill="none" stroke="#22d3ee" strokeWidth="1.5" />
                    <polyline points={chart('waiting')} fill="none" stroke="#fbbf24" strokeWidth="1.5" />
                  </svg>
                  <p className="mt-1">
                    <span className="text-amber-300">■ Esperando {view.waiting.length}</span> <span className="text-cyan-300">■ IA {view.aiOn ? view.aiTotal : 0}</span>
                  </p>
                  <p>
                    HOY: <span className="text-emerald-400">{view.today.orders} pedidos · {view.today.confirmed} conf.</span>
                  </p>
                  {aiLine && (
                    <p>
                      SALDO IA: <span className={aiLine.cls}>{aiLine.text}</span>
                    </p>
                  )}
                  <p className="mt-1 text-[10px] text-slate-400">
                    <span className="text-emerald-400">■</span> &lt;15 min <span className="text-amber-300">■</span> &lt;1 h <span className="text-red-400">■</span> +1 h
                  </p>
                </RetroWindow>
              )}

              {/* A team member's card */}
              {person && (
                <RetroWindow title="Ficha" onClose={() => setPersonKey(null)} className="absolute right-3 bottom-3 z-30 w-[260px] max-w-[calc(100%-24px)]">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-sm text-white font-bold flex items-center justify-center shrink-0" style={{ background: person.color }}>
                      {person.name.trim().charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="text-slate-100 font-bold truncate">{person.name}</p>
                      <p className="text-emerald-400 uppercase">ESTADO: {!person.online ? 'desconectado' : person.typing ? 'escribiendo' : person.onChat ? 'en un chat' : 'conectado'}</p>
                    </div>
                  </div>
                  {person.online && !person.available && <p className="mt-1.5 text-amber-300">No recibe chats nuevos.</p>}
                  {person.onChat && <p className="mt-1.5 truncate">CON: <span className="text-slate-100">{person.onChat}</span></p>}
                  <p className="mt-0.5">CHATS (24 H): <span className="text-slate-100">{person.assigned}</span></p>
                  {multi && <p className="mt-0.5 truncate">TIENDAS: <span className="text-slate-100">{person.stores.join(', ')}</span></p>}
                </RetroWindow>
              )}
            </div>

            {/* The same, as a list (below the office on phones) */}
            <aside className="flex flex-col gap-3 min-h-0 xl:overflow-y-auto">
              <section className="bg-white rounded-2xl border border-slate-200 p-3">
                <h3 className="text-[13px] font-semibold text-slate-900 px-1">Esperan a una persona ({view?.waiting.length || 0})</h3>
                <ul className="mt-1 space-y-0.5">
                  {(view?.waiting || []).slice(0, 30).map(waitingRow)}
                  {view && !view.waiting.length && <li className="text-[12px] text-slate-400 px-1 py-1">Nadie esperando. 🎉</li>}
                </ul>
                {!!view?.stale.length && (
                  <div className="mt-2 border-t border-slate-100 pt-2">
                    <button onClick={() => setShowStale((v) => !v)} className="w-full flex items-center gap-1 px-1 text-[12px] font-semibold text-slate-500">
                      <ChevronDown className={`w-3.5 h-3.5 transition ${showStale ? '' : '-rotate-90'}`} /> Hace más de 3 días ({view.stale.length})
                    </button>
                    {showStale && (
                      <>
                        <p className="px-1 mt-1 text-[11px] text-slate-400">Seguramente ya se atendieron. Puede sacarlos de la espera.</p>
                        <button
                          disabled={!!busy}
                          onClick={() => act(view.stale.map((w) => `${w.org}|${w.id}`), 'pause')}
                          className="mt-1.5 mx-1 h-7 px-2.5 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {busy === 'all' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Marcar todos como atendidos
                        </button>
                        <ul className="mt-1 space-y-0.5">{view.stale.slice(0, 30).map(waitingRow)}</ul>
                      </>
                    )}
                  </div>
                )}
              </section>
              <section className="bg-white rounded-2xl border border-slate-200 p-4">
                <h3 className="text-[13px] font-semibold text-slate-900">Equipo</h3>
                <ul className="mt-2 space-y-0.5">
                  {(view?.team || []).map((p) => (
                    <li key={p.key}>
                      <button onClick={() => setPersonKey(p.key)} className={`w-full flex items-center gap-2 text-[13px] rounded-lg px-1.5 py-1 hover:bg-slate-50 ${personKey === p.key ? 'bg-slate-50' : ''}`}>
                        <span className={`w-2 h-2 rounded-full shrink-0 ${!p.online ? 'bg-slate-300' : p.available ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                        <span className={`flex-1 min-w-0 truncate text-left ${p.online ? 'text-slate-800' : 'text-slate-400'}`}>{p.name}</span>
                        <span className="text-[11px] text-slate-400 shrink-0">{!p.online ? 'desconectado' : p.typing ? 'escribiendo' : p.onChat ? 'en un chat' : 'conectado'}</span>
                      </button>
                    </li>
                  ))}
                  {view && !view.team.length && <li className="text-[12px] text-slate-400">Agrega a tu equipo en Mensajes → Filtros avanzados → Equipo.</li>}
                </ul>
              </section>
              <p className="text-[11px] text-slate-400 px-1">Se actualiza cada 10 segundos. Una persona aparece conectada mientras tiene Konnexa abierto. La luz de la oficina sigue la hora de Colombia.</p>
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
}
