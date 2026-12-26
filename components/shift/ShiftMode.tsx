'use client';

// Modo turno: one thing to solve at a time, the most urgent first, until nothing is left. Each card is solved right
// here; "Después" (or sliding the card away) leaves it for the end. What is pending and in which order: lib/shift.ts.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Clock, Loader2, MessageCircle, PackageX, Phone, Store, Zap } from 'lucide-react';
import ShiftCardView, { type CardResult } from '@/components/shift/ShiftCardView';
import StorePicker, { useInboxStores } from '@/components/crm/StorePicker';
import { isCloud } from '@/lib/cloud';
import type { NoveltyItem } from '@/lib/novelty';
import { newTally, SHIFT_KINDS, shiftCards, sortShift, tallyDone, tallyMoney, type ShiftCard, type ShiftKind, type ShiftTally } from '@/lib/shift';
import type { OrderItem } from '@/lib/types';

const SAVED = 'kx_shift';
const POLL_MS = 45_000;
const LEAVE_MS = 260;
const money = (v: number) => `$${Math.round(v || 0).toLocaleString('es-CO')}`;
const today = () => new Date().toLocaleDateString('en-CA');
export const KIND_ICON: Record<ShiftKind, typeof Phone> = { chat: MessageCircle, call: Phone, novelty: PackageX, office: Store };
const KINDS = Object.keys(SHIFT_KINDS) as ShiftKind[];
const count = (k: ShiftKind, n: number) => `${n} ${n === 1 ? SHIFT_KINDS[k].one : SHIFT_KINDS[k].many}`;

function readTally(): ShiftTally {
  try {
    const t = JSON.parse(localStorage.getItem(SAVED) || 'null') as ShiftTally | null;
    if (t?.day === today() && t.done && t.orders) return { ...newTally(t.day), ...t, done: { ...newTally(t.day).done, ...t.done } };
  } catch {}
  return newTally(today());
}

export default function ShiftMode() {
  const { stores, chosen, sel } = useInboxStores();
  const [cloud, setCloud] = useState<boolean | null>(null);
  const [cards, setCards] = useState<ShiftCard[] | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState<'start' | 'on' | 'end'>('start');
  const [gone, setGone] = useState<string[]>([]);
  const [later, setLater] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<'solved' | 'aside' | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [tally, setTally] = useState<ShiftTally>(() => newTally(''));
  const seq = useRef(0);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    isCloud().then(setCloud);
    setTally(readTally());
  }, []);

  const load = useCallback(async () => {
    if (!cloud || !chosen) return;
    const mine = ++seq.current;
    setLoading(true);
    const several = chosen.length > 1;
    const targets = chosen.length || stores?.length ? chosen : [null]; // no list of stores: the session's one
    const parts = await Promise.all(
      targets.map(async (s) => {
        const headers: Record<string, string> = s && !s.current ? { 'x-kx-org': s.id } : {};
        const get = async (url: string) => {
          const res = await fetch(url, { cache: 'no-store', headers });
          const d = await res.json().catch(() => ({}));
          if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
          return d;
        };
        // What could be read is shown even if one of them fails.
        const [a, b, c] = await Promise.allSettled([get('/api/shift'), get('/api/novelties'), get('/api/calls/queue')]);
        const bad = [a, b, c].find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined;
        const org = s && !s.current ? s.id : '';
        return {
          org,
          // What couldn't be read now stays as it was: a cut in the connection must not take away the card being answered.
          keep: KINDS.filter((k) => (k === 'novelty' ? b : k === 'call' ? c : a).status === 'rejected'),
          cards: shiftCards(
            { org, name: several && s ? s.name : '' },
            {
              chats: a.status === 'fulfilled' ? a.value.chats : [],
              office: a.status === 'fulfilled' ? a.value.office : [],
              novelties: b.status === 'fulfilled' ? (b.value.open as NoveltyItem[]) : [],
              orders: c.status === 'fulfilled' ? (c.value.orders as OrderItem[]) : [],
            },
            Date.now(),
          ),
          error: bad ? `${s ? `${s.name}: ` : ''}${bad.reason?.message || 'sin conexión'}` : '',
        };
      }),
    );
    if (mine !== seq.current) return;
    setLoading(false);
    setFailed(parts.map((p) => p.error).filter(Boolean));
    setCards((old) => sortShift(parts.flatMap((p) => [...p.cards, ...(old || []).filter((x) => x.org === p.org && p.keep.includes(x.kind))])));
  }, [cloud, chosen, stores]);

  useEffect(() => {
    load();
    const again = () => document.visibilityState === 'visible' && load();
    const t = setInterval(again, POLL_MS);
    document.addEventListener('visibilitychange', again);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', again);
    };
  }, [load]);

  const left = useMemo(() => (cards || []).filter((c) => !gone.includes(c.pin)), [cards, gone]);
  const queue = useMemo(() => left.filter((c) => !later.includes(c.pin)), [left, later]);
  const aside = left.filter((c) => later.includes(c.pin));
  // The card on screen stays there when something more urgent comes in.
  // So does one whose customer writes again meanwhile.
  const active = queue.find((c) => c.key === current) || queue[0];
  const activeKey = active?.key || null;
  useEffect(() => setCurrent(activeKey), [activeKey]);

  const move = (card: ShiftCard, how: 'solved' | 'aside', then: () => void) => {
    setLeaving(how);
    setTimeout(() => {
      then();
      setLeaving(null);
      top.current?.scrollIntoView({ block: 'start' });
    }, LEAVE_MS);
  };
  const solve = (card: ShiftCard, r: CardResult) => {
    if (leaving) return;
    setSaid({ ok: r.ok !== false, text: r.text });
    move(card, 'solved', () => {
      setGone((g) => [...g, card.pin]);
      if (r.count !== false)
        setTally((old) => {
          const t = old.day === today() ? old : newTally(today());
          const next: ShiftTally = {
            ...t,
            done: { ...t.done, [card.kind]: t.done[card.kind] + 1 },
            confirmed: t.confirmed + (r.confirmed ? 1 : 0),
            orders: card.orderId && card.money ? { ...t.orders, [`${card.org}:${card.orderId}`]: card.money } : t.orders,
          };
          try {
            localStorage.setItem(SAVED, JSON.stringify(next));
          } catch {}
          return next;
        });
      load();
    });
  };
  const skip = (card: ShiftCard) => {
    if (leaving) return;
    setSaid(null);
    move(card, 'aside', () => setLater((l) => [...l, card.pin]));
  };

  if (cloud === false) return <p className="text-sm text-slate-500">El Modo turno necesita la base de datos conectada.</p>;
  const errors = failed.map((f) => (
    <p key={f} role="alert" className="text-sm text-red-700">
      No se pudo cargar todo. {f}{' '}
      <button type="button" onClick={load} className="font-semibold underline">
        Intentar de nuevo
      </button>
    </p>
  ));
  const picker = stores && <StorePicker stores={stores} sel={sel} />;
  if (!cards)
    return (
      <div className="py-20 flex justify-center" role="status" aria-label="Preparando el turno">
        <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
      </div>
    );

  const done = tallyDone(tally);
  const total = done + left.length;

  if (stage === 'start' && left.length > 0)
    return (
      <div className="space-y-6">
        {picker}
        {errors}
        <section className="rounded-3xl bg-slate-900 text-white p-6 sm:p-9">
          <h1 className="text-[26px] sm:text-[32px] leading-tight font-bold tracking-tight text-balance">
            {left.length === 1 ? 'Hay 1 cosa por resolver' : `Hay ${left.length} cosas por resolver`}
          </h1>
          <p className="mt-2 text-[15px] text-slate-300 max-w-md">Te las muestro de una en una, empezando por la más urgente.</p>
          <ul className="mt-6 space-y-2.5">
            {KINDS.map((k) => {
              const n = left.filter((c) => c.kind === k).length;
              const Icon = KIND_ICON[k];
              return n ? (
                <li key={k} className="flex items-center gap-3 text-[15px]">
                  <Icon className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden /> {count(k, n)}
                </li>
              ) : null;
            })}
          </ul>
          <button type="button" onClick={() => setStage('on')} className="mt-8 h-14 w-full sm:w-auto px-8 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-[17px] font-bold inline-flex items-center justify-center gap-2">
            <Zap className="w-5 h-5" /> {done ? 'Seguir el turno' : 'Empezar turno'}
          </button>
        </section>
        {done > 0 && <p className="text-sm text-slate-600">Hoy ya resolviste {done}.</p>}
      </div>
    );

  if (stage === 'end' || !active)
    return (
      <div className="space-y-6">
        {picker}
        {errors}
        <End
          tally={tally}
          clear={!left.length && !failed.length}
          pending={stage === 'end' ? left.length : aside.length}
          stopped={stage === 'end' && left.length > 0}
          onMore={() => {
            setLater([]);
            setSaid(null);
            setStage('on');
          }}
        />
      </div>
    );

  return (
    <div className="space-y-4">
      <div ref={top} className="scroll-mt-20 space-y-3">
        {picker}
        <div className="flex items-end justify-between gap-3">
          <p className="text-[15px] font-semibold text-slate-900">
            <span className="tabular-nums">
              {done} de {total}
            </span>{' '}
            <span className="font-normal text-slate-600">resueltas hoy</span>
          </p>
          <p className="text-[13px] text-slate-600 text-right">
            <span className="font-semibold text-slate-900 tabular-nums">{money(tallyMoney(tally))}</span> en pedidos atendidos
          </p>
        </div>
        <div role="progressbar" aria-label="Avance del turno" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-2 rounded-full bg-slate-200 overflow-hidden">
          <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${total ? Math.max(done ? 3 : 0, (done / total) * 100) : 0}%` }} />
        </div>
      </div>

      <p role="status" className={`min-h-[20px] text-[13px] font-semibold ${said?.ok === false ? 'text-amber-800' : 'text-emerald-700'}`}>
        {said?.text}
      </p>
      {errors}

      <div className="relative">
        {/* The ones behind, so it reads as a pile that gets smaller. */}
        {queue.length > 2 && <div aria-hidden className="absolute inset-x-6 -bottom-4 h-12 rounded-2xl border border-slate-200 bg-white/60" />}
        {queue.length > 1 && <div aria-hidden className="absolute inset-x-3 -bottom-2 h-12 rounded-2xl border border-slate-200 bg-white" />}
        <ShiftCardView key={`${active.key}|${gone.length + later.length}`} card={active} leaving={leaving} onSolved={(r) => solve(active, r)} onLater={() => skip(active)} />
      </div>

      <div className="pt-5 flex flex-wrap items-center justify-between gap-3 text-[13px] text-slate-600">
        <p className="inline-flex items-center gap-1.5">
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Clock className="w-3.5 h-3.5" />}
          {queue.length === 1 ? 'Es la última' : `Quedan ${queue.length}`}
          {aside.length > 0 && ` · ${aside.length} para después`}
        </p>
        <button type="button" onClick={() => setStage('end')} className="min-h-10 font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-2">
          Terminar turno
        </button>
      </div>
    </div>
  );
}

const COLORS = ['#10C569', '#0A6CF0', '#F59E0B', '#F43F5E', '#0F172A'];
function Confetti() {
  const bits = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => {
        const a = (Math.PI * (i + 0.5)) / 36;
        const far = 120 + ((i * 53) % 130);
        return { x: Math.cos(a) * far * 1.4, y: 60 - Math.sin(a) * far, r: (i * 97) % 540, c: COLORS[i % COLORS.length], d: (i % 6) * 0.03 };
      }),
    [],
  );
  return (
    <span aria-hidden className="absolute left-1/2 top-16 pointer-events-none">
      {bits.map((b, i) => (
        <span key={i} className="kx-confetti absolute block w-2 h-3 rounded-[2px]" style={{ background: b.c, animationDelay: `${b.d}s`, ['--x' as string]: `${b.x}px`, ['--y' as string]: `${b.y}px`, ['--r' as string]: `${b.r}deg` }} />
      ))}
    </span>
  );
}

function End({ tally, clear, pending, stopped, onMore }: { tally: ShiftTally; clear: boolean; pending: number; stopped: boolean; onMore: () => void }) {
  const done = tallyDone(tally);
  const value = tallyMoney(tally);
  return (
    <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 sm:p-9">
      {clear && done > 0 && <Confetti />}
      <h1 className="text-[26px] sm:text-[32px] leading-tight font-bold tracking-tight text-slate-900">{clear ? 'Todo al día' : stopped ? 'Turno terminado' : 'Por ahora, eso es todo'}</h1>
      <p className="mt-2 text-[15px] text-slate-600">
        {clear ? 'No queda nada por resolver. Si llega algo nuevo, aparece aquí solo.' : pending ? (pending === 1 ? 'Queda 1 por resolver.' : `Quedan ${pending} por resolver.`) : 'Falta revisar lo que no se pudo cargar.'}
      </p>
      {done > 0 && (
        <dl className="mt-6 divide-y divide-slate-100 border-y border-slate-100 text-[15px]">
          {(
            [
              ['Resueltas hoy', String(done), true],
              ...KINDS.filter((k) => tally.done[k]).map((k) => [{ chat: 'Chats atendidos', call: 'Llamadas anotadas', novelty: 'Novedades atendidas', office: 'Avisos de paquete en oficina' }[k], String(tally.done[k]), false]),
              ...(tally.confirmed ? [['Pedidos confirmados', String(tally.confirmed), false]] : []),
              ...(value ? [['En pedidos atendidos', money(value), true]] : []),
            ] as [string, string, boolean][]
          ).map(([label, v, strong]) => (
            <div key={label} className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-600">{label}</dt>
              <dd className={`tabular-nums ${strong ? 'font-bold text-slate-900' : 'text-slate-900'}`}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-6 flex flex-wrap gap-2">
        {pending > 0 && (
          <button type="button" onClick={onMore} className="h-12 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[15px] font-semibold">
            {stopped ? 'Seguir el turno' : 'Ver las que dejé'}
          </button>
        )}
        <Link href="/dashboard" className="h-12 px-5 rounded-xl border border-slate-200 text-slate-800 hover:bg-slate-50 text-[15px] font-semibold inline-flex items-center">
          Ir a Inicio
        </Link>
      </div>
    </section>
  );
}
