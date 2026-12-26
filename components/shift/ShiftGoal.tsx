'use client';

// Modo turno: the day's goal of each store, who has confirmed what, and the days in a row it was reached.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Loader2, Target } from 'lucide-react';
import Confetti from '@/components/shift/Confetti';
import { useManager } from '@/components/account/ManagersOnly';
import type { InboxStore } from '@/lib/inbox-stores';
import { WEEK, type GoalView } from '@/lib/shift-goal';

export interface StoreGoal {
  org: string; // '' = the session's store
  name: string;
  view: GoalView;
}
const head = (org: string): Record<string, string> => (org ? { 'x-kx-org': org } : {});
const days = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;
const confirmed = (n: number) => (n === 1 ? 'pedido confirmado' : 'pedidos confirmados');

export function useGoals(cloud: boolean | null, stores: InboxStore[] | null, chosen: InboxStore[] | null) {
  const [goals, setGoals] = useState<StoreGoal[]>([]);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!cloud || !chosen) return;
    const mine = ++seq.current;
    const several = chosen.length > 1;
    const list = await Promise.all(
      (chosen.length || stores?.length ? chosen : [null]).map(async (s) => {
        const org = s && !s.current ? s.id : '';
        const d = await fetch('/api/shift/goal', { cache: 'no-store', headers: head(org) }).then((r) => r.json()).catch(() => null);
        return { org, name: several && s ? s.name : '', view: d?.success ? (d as GoalView) : null };
      }),
    );
    if (mine !== seq.current) return;
    // One that couldn't be read keeps what it had.
    setGoals((old) => list.map((x) => (x.view ? (x as StoreGoal) : old.find((o) => o.org === x.org))).filter((x): x is StoreGoal => Boolean(x)));
  }, [cloud, chosen, stores]);
  const put = (org: string, view: GoalView) => setGoals((old) => old.map((g) => (g.org === org ? { ...g, view } : g)));
  return { goals, load, put };
}

function Bar({ done, goal, dark }: { done: number; goal: number; dark?: boolean }) {
  return (
    <div role="progressbar" aria-label="Meta del día" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(done, goal)} className={`rounded-full overflow-hidden ${dark ? 'h-3 bg-slate-100' : 'h-1.5 bg-slate-200'}`}>
      <div className="h-full rounded-full bg-amber-500 transition-[width] duration-700" style={{ width: `${Math.min(100, (done / goal) * 100)}%` }} />
    </div>
  );
}

// During the shift: one line under the person's own progress.
export function GoalLine({ goals }: { goals: StoreGoal[] }) {
  const list = goals.filter((g) => g.view.goal);
  if (!list.length) return null;
  const goal = list.reduce((n, g) => n + g.view.goal!, 0);
  const done = list.reduce((n, g) => n + g.view.done, 0);
  const all = list.every((g) => g.view.metToday);
  const streak = list.length === 1 ? list[0].view.streak : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-[13px] text-slate-600">
        <p>
          Equipo:{' '}
          <span className="font-semibold text-slate-900 tabular-nums">
            {done} de {goal}
          </span>{' '}
          confirmados{all && <b className="font-semibold text-emerald-700"> · Meta cumplida</b>}
        </p>
        {streak > 0 && (
          <p className="inline-flex items-center gap-1 font-semibold text-amber-800">
            <Flame className="w-4 h-4" aria-hidden /> <span className="sr-only">Racha: </span>
            {days(streak)}
          </p>
        )}
      </div>
      <Bar done={done} goal={goal} />
    </div>
  );
}

export function GoalBoard({ goals, onSaved }: { goals: StoreGoal[]; onSaved: (org: string, v: GoalView) => void }) {
  const { can } = useManager();
  const shown = goals.filter((g) => g.view.goal || can(g.org));
  if (!shown.length) return null;
  return (
    <div className="space-y-4">
      {shown.map((g) => (
        <GoalCard key={g.org} g={g} manage={can(g.org)} onSaved={(v) => onSaved(g.org, v)} />
      ))}
    </div>
  );
}

function GoalCard({ g, manage, onSaved }: { g: StoreGoal; manage: boolean; onSaved: (v: GoalView) => void }) {
  const v = g.view;
  const [edit, setEdit] = useState(false);
  // Celebrated when it happens in front of the person, not every time they come back.
  const was = useRef(v.metToday);
  const [party, setParty] = useState(false);
  useEffect(() => {
    if (v.metToday && !was.current) setParty(true);
    was.current = v.metToday;
  }, [v.metToday]);
  const box = 'relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 sm:p-6';

  if (edit)
    return (
      <section className={box}>
        <GoalForm
          g={g}
          onDone={(x) => {
            if (x) onSaved(x);
            setEdit(false);
          }}
        />
      </section>
    );
  if (!v.goal)
    return (
      <section className={`${box} flex flex-wrap items-center justify-between gap-3`}>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-slate-900">Meta del día{g.name && ` de ${g.name}`}</h2>
          <p className="text-[14px] text-slate-600">Pon cuántos pedidos quieren confirmar cada día y todo el equipo ve cómo se llena.</p>
        </div>
        <button type="button" onClick={() => setEdit(true)} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-[14px] font-semibold text-slate-900 hover:bg-slate-50 inline-flex items-center gap-2">
          <Target className="w-4 h-4" /> Poner una meta
        </button>
      </section>
    );

  const left = Math.max(0, v.goal - v.done);
  const top = Math.max(1, v.alone, ...v.team.map((t) => t.closed));
  return (
    <section aria-label={`Meta del día${g.name && ` de ${g.name}`}`} className={`${box} space-y-4`}>
      {party && <Confetti />}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[14px] text-slate-600">Meta de hoy{g.name && ` de ${g.name}`}</h2>
          <p className="text-[22px] sm:text-[26px] font-bold leading-tight text-slate-900 tabular-nums">
            {v.done} de {v.goal} <span className="text-[15px] font-normal text-slate-600">{confirmed(v.goal)}</span>
          </p>
        </div>
        {manage && (
          <button type="button" onClick={() => setEdit(true)} className="min-h-10 shrink-0 text-[13px] font-semibold text-brand-navy hover:underline">
            Cambiar meta
          </button>
        )}
      </div>
      <Bar done={v.done} goal={v.goal} dark />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[14px]">
        <p className={v.metToday ? 'font-semibold text-emerald-700' : 'text-slate-700'}>{v.metToday ? 'Meta cumplida' : v.off ? 'Hoy no es día de meta: la racha no se pierde.' : left === 1 ? 'Falta 1.' : `Faltan ${left}.`}</p>
        <p className="inline-flex items-center gap-1.5 text-slate-700">
          <Flame className={`w-4 h-4 ${v.streak ? 'text-amber-600' : 'text-slate-400'}`} aria-hidden />
          {v.streak ? (
            <b className="font-semibold text-amber-800">{v.streak === 1 ? 'Racha de 1 día' : `Racha de ${v.streak} días seguidos`}</b>
          ) : (
            'La racha empieza al cumplir la meta'
          )}
        </p>
      </div>
      {v.showTeam && v.done > 0 && (
        <ul className="space-y-2.5 border-t border-slate-100 pt-4 text-[14px]">
          {v.team.map((t, i) => (
            <Row key={`${t.name}${i}`} name={t.me ? `${t.name} (tú)` : t.name} n={t.closed} part={t.closed / top} color={t.color || '#0A6CF0'} strong={t.me} />
          ))}
          {v.alone > 0 && <Row name="Sin asesor" n={v.alone} part={v.alone / top} color="#94A3B8" />}
        </ul>
      )}
    </section>
  );
}

function Row({ name, n, part, color, strong }: { name: string; n: number; part: number; color: string; strong?: boolean }) {
  return (
    <li className="grid grid-cols-[minmax(0,9rem)_1fr_2.5rem] sm:grid-cols-[minmax(0,13rem)_1fr_2.5rem] items-center gap-3">
      <span className={`truncate ${strong ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{name}</span>
      <span aria-hidden className="h-2">
        <span className="block h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max(4, part * 100)}%`, background: color }} />
      </span>
      <span className="text-right font-semibold text-slate-900 tabular-nums">{n}</span>
    </li>
  );
}

function GoalForm({ g, onDone }: { g: StoreGoal; onDone: (v: GoalView | null) => void }) {
  const [n, setN] = useState(g.view.goal ? String(g.view.goal) : '');
  const [work, setWork] = useState(g.view.days);
  const [showTeam, setShowTeam] = useState(g.view.showTeam);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (goal: number) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/shift/goal', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...head(g.org) }, body: JSON.stringify({ goal, days: work, showTeam }) });
      const d = await res.json().catch(() => ({}));
      if (!d.success) throw new Error(d.error || 'No se pudo guardar.');
      onDone(d as GoalView);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const v = Number(n);
        if (!Number.isInteger(v) || v < 1) return setError('Escribe cuántos pedidos, por ejemplo 20.');
        save(v);
      }}
      className="space-y-4"
    >
      <h2 className="text-[17px] font-bold text-slate-900">Meta del día{g.name && ` de ${g.name}`}</h2>
      <label className="block text-[14px] text-slate-800">
        Pedidos confirmados por día
        <input autoFocus type="number" inputMode="numeric" min={1} max={2000} value={n} onChange={(e) => setN(e.target.value)} placeholder="20" className="mt-1.5 block w-32 h-11 rounded-xl border border-slate-300 px-3 text-[16px] text-slate-900" />
      </label>
      <fieldset>
        <legend className="text-[14px] text-slate-800">Días que trabaja el equipo</legend>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {WEEK.map((d) => {
            const on = work.includes(d.id);
            return (
              <button key={d.id} type="button" aria-pressed={on} aria-label={d.name} onClick={() => setWork(on ? work.filter((x) => x !== d.id) : [...work, d.id])} className={`w-10 h-10 rounded-xl border text-[14px] font-semibold ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>
                {d.short}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[13px] text-slate-600">Los demás días y los festivos no rompen la racha.</p>
      </fieldset>
      <label className="flex items-start gap-2 text-[14px] text-slate-800">
        <input type="checkbox" checked={showTeam} onChange={(e) => setShowTeam(e.target.checked)} className="mt-0.5 w-4 h-4" />
        Mostrarle al equipo cuántos lleva cada asesor
      </label>
      {error && (
        <p role="alert" className="text-[13px] text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} className="min-h-[44px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[14px] font-semibold inline-flex items-center gap-2 disabled:opacity-50">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Guardar meta
        </button>
        <button type="button" onClick={() => onDone(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-[14px] font-semibold text-slate-800 hover:bg-slate-50">
          Cancelar
        </button>
        {g.view.goal && (
          <button type="button" disabled={busy} onClick={() => (sure ? save(0) : setSure(true))} className="min-h-[44px] sm:ml-auto text-[13px] font-semibold text-red-700 hover:underline">
            {sure ? 'Se pierde la racha. Toca otra vez para quitarla' : 'Quitar meta'}
          </button>
        )}
      </div>
    </form>
  );
}
