'use client';

// One mass send: how it goes, what each customer did, and what to do next with each group.
import React, { useEffect, useRef, useState } from 'react';
import { Skeleton } from '@/components/layout/Loading';
import Link from 'next/link';
import { ArrowLeft, CalendarClock, Copy, Download, Loader2, Pause, Play, RefreshCw, RotateCcw, Search, Send, Trash2, Users } from 'lucide-react';
import { fillBody, rowVars, type BroadcastMeta, type BroadcastRow, type BroadcastStats, type RowResult } from '@/lib/broadcast';
import { nextAdTime } from '@/lib/broadcast-hours';
import { Pager, type Start } from './NewBroadcast';
import { Progress, StatePill, call, card, cop, input, percent, plural, primary, secondary, when } from './shared';

type Detail = Omit<BroadcastMeta, 'lease'> & { rows: BroadcastRow[]; results: Record<string, RowResult>; stats: BroadcastStats };
type Filter = 'all' | 'sent' | 'delivered' | 'read' | 'unread' | 'replied' | 'quiet' | 'bought' | 'problem' | 'pending';
const PAGE = 50;

const matches = (f: Filter, r: BroadcastRow, x: RowResult) => {
  const sent = r.status === 'sent';
  switch (f) {
    case 'sent': return sent;
    case 'delivered': return Boolean(x.delivered);
    case 'read': return Boolean(x.read);
    case 'unread': return sent && !x.read && !x.undelivered;
    case 'replied': return Boolean(x.replied);
    case 'quiet': return Boolean(x.read) && !x.replied && !x.order;
    case 'bought': return Boolean(x.order);
    case 'problem': return r.status === 'failed' || r.status === 'skipped' || Boolean(x.undelivered);
    case 'pending': return r.status === 'pending' || r.status === 'sending';
    default: return true;
  }
};
const GROUP: Record<Filter, string> = { all: 'Todos', sent: 'Enviados', delivered: 'Entregados', read: 'Leyeron', unread: 'Sin leer', replied: 'Respondieron', quiet: 'Leyeron y no respondieron', bought: 'Compraron', problem: 'No llegó', pending: 'Pendientes' };

export default function BroadcastDetail({ id, notice, onBack, onNew }: { id: string; notice?: string; onBack: () => void; onNew: (s: Start) => void }) {
  const [b, setB] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(notice || null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const alive = useRef(true);

  const load = async () => {
    try {
      const d = await call<{ broadcast: Detail }>(`/api/broadcasts/${id}`);
      if (alive.current) setB(d.broadcast);
    } catch (e: any) {
      if (alive.current) setError(e.message);
    }
  };
  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // While it's sending: the counts every 3 s (light) and each customer's result every 30 s.
  const live = b?.state === 'running' || (b?.state === 'scheduled' && Date.parse(b.at || '') - Date.now() < 10 * 60_000);
  useEffect(() => {
    if (!live) return;
    let n = 0;
    const every = setInterval(async () => {
      if (document.hidden) return;
      n++;
      const d = await call<{ broadcast: BroadcastMeta }>(`/api/broadcasts/${id}?solo=estado`).catch(() => null);
      if (!d || !alive.current) return;
      setB((x) => (x ? { ...x, ...d.broadcast, stats: x.stats } : x));
      if (n % 10 === 0 || !['running', 'scheduled'].includes(d.broadcast.state)) load();
    }, 3000);
    return () => clearInterval(every);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, id]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const patch = (key: string, body: object) => act(key, () => call(`/api/broadcasts/${id}`, body, 'PATCH'));

  if (!b)
    return (
      <div className="space-y-4">
        <Back onBack={onBack} />
        {error ? <p className="text-sm text-red-600">{error}</p> : <Skeleton shape="table" />}
      </div>
    );

  const pending = b.total - b.sent - b.failed - b.skipped;
  const s = b.stats;
  const res = (r: BroadcastRow) => b.results[r.phone] || {};
  const count = (f: Filter) => b.rows.filter((r) => matches(f, r, res(r))).length;
  const q = query.trim().toLowerCase();
  const shown = b.rows.map((r, i) => ({ r, i })).filter(({ r }) => matches(filter, r, res(r)) && (!q || `${r.name} ${r.phone}`.toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const retry = b.rows.filter((r) => r.status === 'failed' && !r.unsure).length;
  const pick = (f: Filter) => (setFilter(f), setPage(0));

  const again = (rows: BroadcastRow[], suffix: string, followUp = false) =>
    onNew({ followUp, name: `${b.name} · ${suffix}`, template: { name: b.template.name, lang: b.template.lang }, vars: b.vars, image: b.image, columns: b.columns, rows: rows.map((r) => ({ phone: r.phone, name: r.name, cols: r.cols, status: 'pending' as const })) });
  const download = () => {
    // A leading = + - @ would run as a formula in Excel.
    const cell = (v: unknown) => `"${String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
    const lines = [['Celular', 'Nombre', ...b.columns, 'Resultado', 'Enviado', 'Pedido', 'Valor'], ...shown.map(({ r }) => [r.phone, r.name, ...b.columns.map((_, k) => r.cols[k] || ''), outcome(r, res(r)).text, when(r.sentAt), res(r).order?.number || '', res(r).order?.total || ''])];
    const url = URL.createObjectURL(new Blob(['\ufeff' + lines.map((l) => l.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${b.name.replace(/[^a-zA-Z0-9áéíóúñÁÉÍÓÚÑ]+/g, '-')}-${GROUP[filter].toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tiles: [Filter, string, string][] = [
    ['sent', b.sent.toLocaleString('es-CO'), `de ${b.total.toLocaleString('es-CO')}`],
    ['delivered', s.delivered.toLocaleString('es-CO'), percent(s.delivered, b.sent)],
    ['read', s.read.toLocaleString('es-CO'), percent(s.read, b.sent)],
    ['replied', s.replied.toLocaleString('es-CO'), percent(s.replied, b.sent)],
    ['bought', s.orders.toLocaleString('es-CO'), s.revenue ? cop(s.revenue) : percent(s.orders, b.sent)],
    ['problem', count('problem').toLocaleString('es-CO'), 'ver motivo'],
  ];

  return (
    <div className="space-y-4">
      <Back onBack={onBack} />
      <div className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex-1 min-w-[200px]">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-slate-900">{b.name}</h2>
              <StatePill b={b} />
            </div>
            <p className="text-[12.5px] text-slate-500 mt-0.5">
              Plantilla <span className="font-mono">{b.template.name}</span> · creado {when(b.createdAt)}
              {b.by ? ` por ${b.by}` : ''}
            </p>
          </div>
          <button type="button" onClick={() => again(b.rows, 'copia')} className="h-9 px-2 text-[13px] text-slate-600 hover:text-slate-900 inline-flex items-center gap-1">
            <Copy className="w-4 h-4" /> Duplicar
          </button>
          <button
            type="button"
            disabled={busy !== null || b.state === 'running'}
            onClick={async () => {
              if (!confirm('¿Borrar este envío y sus resultados? Los mensajes ya enviados no se borran de los chats.')) return;
              setBusy('del');
              try {
                await call(`/api/broadcasts/${id}`, undefined, 'DELETE');
                onBack();
              } catch (e: any) {
                setError(e.message);
                setBusy(null);
              }
            }}
            className="h-9 px-2 text-[13px] text-slate-600 hover:text-red-600 inline-flex items-center gap-1 disabled:opacity-40"
          >
            <Trash2 className="w-4 h-4" /> Borrar
          </button>
        </div>

        <Progress b={b} />
        {b.state === 'running' && <p className="text-sm text-slate-700">Enviando… faltan {pending.toLocaleString('es-CO')}. Puedes cerrar esta página: el envío sigue.</p>}
        {b.state === 'scheduled' && (
          <p className="text-sm text-slate-700">
            {b.why === 'hours' ? 'El horario para publicidad está cerrado: sigue solo' : 'Sale'} <b>{when(b.at)}</b> para {plural(pending, 'cliente', 'clientes')}
          </p>
        )}
        {b.state === 'paused' && b.why && <p className="text-sm text-amber-700">Se detuvo porque varios envíos seguidos fallaron: {b.why}</p>}
        {b.state === 'draft' && <p className="text-sm text-slate-700">Todavía no se ha enviado nada.</p>}

        <div className="flex flex-wrap items-center gap-2">
          {b.state === 'running' && (
            <button type="button" onClick={() => patch('pause', { action: 'pause' })} disabled={busy !== null} className={secondary}>
              <Pause className="w-4 h-4" /> Pausar
            </button>
          )}
          {b.state === 'scheduled' && (
            <button type="button" onClick={() => patch('pause', { action: 'pause' })} disabled={busy !== null} className={secondary}>
              <Pause className="w-4 h-4" /> Cancelar programación
            </button>
          )}
          {(b.state === 'draft' || b.state === 'paused') && pending > 0 && (
            <>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => confirm(`¿Enviar «${b.template.name}» a ${plural(pending, 'cliente', 'clientes')}?${b.template.category === 'MARKETING' ? ' Meta cobra cada mensaje de marketing.' : ''}`) && patch('start', { action: 'start' })}
                className="h-10 px-4 rounded-xl bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                {busy === 'start' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} {b.sent ? 'Seguir con los' : 'Enviar a los'} {pending.toLocaleString('es-CO')} pendientes
              </button>
              <button type="button" onClick={() => setAt((v) => (v === null ? local(nextAdTime(Date.now() + 3600_000)) : null))} className={secondary}>
                <CalendarClock className="w-4 h-4" /> Programar
              </button>
            </>
          )}
          {b.state !== 'running' && b.state !== 'scheduled' && retry > 0 && (
            <button type="button" onClick={() => patch('retry', { action: 'retry' })} disabled={busy !== null} className={secondary}>
              {busy === 'retry' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />} Reintentar {plural(retry, 'error', 'errores')}
            </button>
          )}
          <button type="button" onClick={() => act('load', load)} disabled={busy !== null} className={secondary}>
            <RefreshCw className={`w-4 h-4 ${busy === 'load' ? 'animate-spin' : ''}`} /> Actualizar
          </button>
        </div>
        {at !== null && (b.state === 'draft' || b.state === 'paused') && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[12px] text-slate-600 max-w-xs flex-1 min-w-[200px]">
              Fecha y hora
              <input type="datetime-local" value={at} min={local(Date.now())} onChange={(e) => setAt(e.target.value)} className={input} />
            </label>
            <button type="button" disabled={busy !== null || !(Date.parse(at) > Date.now())} onClick={() => patch('at', { action: 'start', at: new Date(at).toISOString() }).then(() => setAt(null))} className={primary}>
              Programar
            </button>
          </div>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>

      {b.sent + b.failed + b.skipped > 0 && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {tiles.map(([f, n, sub]) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => pick(filter === f ? 'all' : f)} className={`rounded-2xl border p-3.5 text-left transition ${filter === f ? 'border-slate-900 bg-white ring-1 ring-slate-900' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                <span className="block text-[12.5px] text-slate-600">{GROUP[f]}</span>
                <span className="block text-xl font-semibold text-slate-900 tabular-nums">{n}</span>
                <span className="block text-[12px] text-slate-500">{sub}</span>
              </button>
            ))}
          </div>
          <p className="text-[12px] text-slate-500 px-1">
            Respondieron: en los 3 días siguientes. Compraron: hicieron un pedido nuevo en los 7 días siguientes (sin contar cancelados), aunque pudo ser por otro motivo. Quien tiene apagadas las confirmaciones de lectura no aparece en «Leyeron».
          </p>
        </>
      )}

      <div className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Ver clientes" value={filter} onChange={(e) => pick(e.target.value as Filter)} className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm">
            {(Object.keys(GROUP) as Filter[]).map((f) => (
              <option key={f} value={f}>
                {GROUP[f]} ({count(f)})
              </option>
            ))}
          </select>
          <label className="relative flex-1 min-w-[160px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={query} onChange={(e) => (setQuery(e.target.value), setPage(0))} aria-label="Buscar cliente" placeholder="Buscar cliente" className="w-full h-10 rounded-lg border border-slate-200 pl-9 pr-3 text-sm" />
          </label>
          <button type="button" onClick={download} disabled={!shown.length} className={secondary}>
            <Download className="w-4 h-4" /> Descargar
          </button>
          {filter !== 'all' && shown.length > 0 && (
            <button type="button" onClick={() => again(shown.map((x) => x.r), GROUP[filter].toLowerCase(), true)} className={primary}>
              <Users className="w-4 h-4" /> Nuevo envío a {shown.length === 1 ? 'este' : `estos ${shown.length.toLocaleString('es-CO')}`}
            </button>
          )}
        </div>
        <div className="divide-y divide-slate-100">
          {shown.slice(page * PAGE, (page + 1) * PAGE).map(({ r, i }) => {
            const o = outcome(r, res(r));
            const text = fillBody(b.template.body, rowVars(b, r));
            return (
              <div key={r.phone} className="py-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                <div className="flex-1 min-w-[200px]">
                  <p className="font-medium text-slate-900">
                    {r.status === 'sent' ? (
                      <Link href={`/crm?c=${r.phone}`} className="hover:underline">
                        {r.name || 'Sin nombre'}
                      </Link>
                    ) : (
                      r.name || 'Sin nombre'
                    )}{' '}
                    <span className="text-slate-500 font-normal">+{r.phone}</span>
                  </p>
                  {o.why ? (
                    <p className="text-[12px] text-red-600">{o.why}</p>
                  ) : (
                    <p className="text-slate-500 truncate" title={text}>
                      {text}
                    </p>
                  )}
                </div>
                <span className={`text-[12px] font-semibold ${o.style}`} title={when(r.sentAt)}>
                  {o.text}
                </span>
                {(r.status === 'pending' || r.status === 'failed') && b.state !== 'running' && b.state !== 'scheduled' && (
                  <button
                    type="button"
                    onClick={() => (!r.unsure || confirm('No se sabe si este mensaje alcanzó a salir. ¿Ya revisaste el chat y quieres enviarlo?')) && act(`row${i}`, () => call(`/api/broadcasts/${id}/send`, { index: i }))}
                    disabled={busy !== null}
                    className="h-8 px-3 rounded-lg border border-slate-200 text-[12px] font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    {busy === `row${i}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} {r.status === 'failed' ? 'Reintentar' : 'Enviar'}
                  </button>
                )}
              </div>
            );
          })}
          {!shown.length && <p className="py-3 text-sm text-slate-500">Nadie en este grupo.</p>}
        </div>
        {pages > 1 && <Pager page={Math.min(page, pages - 1)} pages={pages} onPage={setPage} />}
      </div>
    </div>
  );
}

const local = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function outcome(r: BroadcastRow, x: RowResult): { text: string; style: string; why?: string } {
  if (r.status === 'failed') return { text: 'Error', style: 'text-red-600', why: r.error };
  if (r.status === 'skipped') return { text: 'Omitido', style: 'text-slate-500', why: r.error };
  if (r.status === 'sending') return { text: 'Enviando…', style: 'text-slate-500' };
  if (r.status === 'pending') return { text: 'Pendiente', style: 'text-slate-500' };
  if (x.order) return { text: `Compró ${cop(x.order.total)}`, style: 'text-emerald-700' };
  if (x.undelivered) return { text: 'No entregado', style: 'text-red-600', why: x.undelivered };
  if (x.replied) return { text: 'Respondió', style: 'text-emerald-700' };
  if (x.read) return { text: 'Leído', style: 'text-sky-700' };
  if (x.delivered) return { text: 'Entregado', style: 'text-slate-600' };
  return { text: 'Enviado', style: 'text-slate-600' };
}

function Back({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} className="text-sm text-slate-600 inline-flex items-center gap-1 hover:text-slate-900">
      <ArrowLeft className="w-4 h-4" /> Envíos masivos
    </button>
  );
}
