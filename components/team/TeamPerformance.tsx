'use client';

// Asesores: how each person of the team is doing (owner and admins). Numbers: lib/team-report.ts.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Loader2, RefreshCw } from 'lucide-react';
import { useManager } from '@/components/account/ManagersOnly';
import { TAG_COLORS, type TagColor } from '@/lib/crm';
import { RANGES, type ReportRange, type TeamReport, type TeamRow } from '@/lib/team-report';

const money = (v: number) => `$${Math.round(v).toLocaleString('es-CO')}`;
const minutes = (m: number | null) => (m === null ? '—' : m < 1 ? 'Menos de 1 min' : m < 60 ? `${Math.round(m)} min` : `${(Math.round((m / 60) * 10) / 10).toLocaleString('es-CO')} h`);
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`;
const worked = (r: TeamRow) => Boolean(r.messages || r.closed || r.waitingNow || r.novelties);

// Of the orders this person closed that already ended: how many were delivered.
function delivery(r: TeamRow): string {
  const ended = r.delivered + r.returned;
  return ended ? `${Math.round((r.delivered / ended) * 100)} % (${r.delivered} de ${ended})` : '—';
}

function Avatar({ r }: { r: TeamRow }) {
  const c = r.color ? TAG_COLORS[r.color as TagColor] : undefined;
  return <span className={`w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-bold shrink-0 ${c?.chip || 'bg-slate-100 text-slate-700'}`}>{r.name.trim().charAt(0).toUpperCase() || '?'}</span>;
}

function Waiting({ n }: { n: number }) {
  return n ? <span className="inline-block rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-[12px] font-semibold">{n}</span> : <span className="text-slate-500">0</span>;
}

export default function TeamPerformance() {
  const { ready, can } = useManager();
  const allowed = ready && can();
  const [range, setRange] = useState<ReportRange>('7d');
  const [data, setData] = useState<TeamReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/whatsapp/team-report?range=${range}`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || 'No se pudo cargar. Intenta de nuevo.');
      if (mine === seq.current) setData(d);
    } catch (e: any) {
      if (mine === seq.current) {
        setData(null);
        setError(e.message);
      }
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  if (ready && !allowed) return <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Solo el dueño o un administrador ven el rendimiento del equipo.</p>;

  const active = (data?.rows || []).filter(worked);
  const idle = (data?.rows || []).filter((r) => !worked(r));
  const closedAll = data ? data.team.closed + data.alone.closed : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-slate-600 max-w-xl">Quién atiende, qué tan rápido responde y cuántos pedidos cierra cada persona de tu equipo.</p>
        <button onClick={load} disabled={loading || !allowed} className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-60">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Actualizar
        </button>
      </div>
      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0" role="group" aria-label="Periodo">
        {RANGES.map((r) => (
          <button key={r.id} aria-pressed={range === r.id} onClick={() => setRange(r.id)} className={`h-10 px-4 rounded-full text-[13px] font-medium whitespace-nowrap ${range === r.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            {r.label}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {!data && !error && <div className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />}

      {data && (
        <div className={`space-y-5 ${loading ? 'opacity-60' : ''}`}>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ['Chats atendidos', data.team.chats.toLocaleString('es-CO'), 'por personas del equipo'],
              ['Responden en', minutes(data.team.medianReplyMin), 'la mitad de las veces, o menos'],
              ['Pedidos cerrados', data.team.closed.toLocaleString('es-CO'), `de ${closedAll.toLocaleString('es-CO')} confirmados`],
              ['Ventas del equipo', money(data.team.sold), 'valor de esos pedidos'],
            ].map(([label, value, hint]) => (
              <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 min-w-0">
                <dt className="text-[13px] text-slate-600">{label}</dt>
                <dd className="mt-1 text-xl sm:text-2xl font-semibold text-slate-900 break-words">{value}</dd>
                <dd className="text-[12px] text-slate-500">{hint}</dd>
              </div>
            ))}
          </dl>

          {active.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">Nadie del equipo tuvo actividad en este periodo.</p>
              <p className="text-[13px] text-slate-600">
                Aparecen aquí cuando respondan chats o confirmen pedidos con su propia cuenta. <Link href="/equipo" className="font-semibold text-brand-blue">Invitar personas →</Link>
              </p>
            </div>
          ) : (
            <>
              <div className="hidden lg:block rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <table className="w-full text-[13px]">
                  <thead className="bg-slate-50 text-slate-600 text-right">
                    <tr>
                      {['Persona', 'Chats atendidos', 'Responde en', 'Esperan ahora', 'Pedidos cerrados', 'Ventas', 'Entregados', 'Novedades resueltas'].map((h, i) => (
                        <th key={h} scope="col" className={`px-3 py-3 font-medium ${i ? '' : 'text-left pl-4'}`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-right text-slate-800">
                    {active.map((r) => (
                      <tr key={r.key}>
                        <th scope="row" className="pl-4 pr-3 py-3 text-left font-semibold text-slate-900">
                          <span className="flex items-center gap-2.5">
                            <Avatar r={r} /> {r.name}
                          </span>
                        </th>
                        <td className="px-3 py-3">
                          {r.chats.toLocaleString('es-CO')}
                          <span className="block text-[12px] text-slate-500">{plural(r.messages, 'mensaje', 'mensajes')}</span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">{minutes(r.medianReplyMin)}</td>
                        <td className="px-3 py-3">
                          <Waiting n={r.waitingNow} />
                        </td>
                        <td className="px-3 py-3 font-semibold">{r.closed.toLocaleString('es-CO')}</td>
                        <td className="px-3 py-3 font-semibold whitespace-nowrap">{money(r.sold)}</td>
                        <td className="px-3 py-3 whitespace-nowrap">{delivery(r)}</td>
                        <td className="px-3 py-3">{r.novelties}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="lg:hidden space-y-3">
                {active.map((r) => (
                  <li key={r.key} className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="flex items-center gap-3">
                      <Avatar r={r} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 truncate">{r.name}</p>
                        <p className="text-[13px] text-slate-600">{plural(r.closed, 'pedido cerrado', 'pedidos cerrados')}</p>
                      </div>
                      <p className="text-base font-semibold text-slate-900 whitespace-nowrap">{money(r.sold)}</p>
                    </div>
                    <dl className="mt-3 pt-3 border-t border-slate-100 space-y-1.5 text-[13px]">
                      {(
                        [
                          ['Chats atendidos', `${r.chats.toLocaleString('es-CO')} (${plural(r.messages, 'mensaje', 'mensajes')})`],
                          ['Responde en', minutes(r.medianReplyMin)],
                          ['Esperan ahora', <Waiting key="w" n={r.waitingNow} />],
                          ['Entregados', delivery(r)],
                          ['Novedades resueltas', r.novelties],
                        ] as [string, React.ReactNode][]
                      ).map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-3">
                          <dt className="text-slate-600">{k}</dt>
                          <dd className="font-medium text-slate-900 text-right">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            </>
          )}

          {data.alone.closed > 0 && (
            <p className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-[13px] text-slate-700">
              <span className="font-semibold text-slate-900">Sin asesor: {plural(data.alone.closed, 'pedido', 'pedidos')} por {money(data.alone.sold)}.</span> Los confirmó el cliente, el asistente o la llamada con IA, o no quedó registrado quién del equipo lo hizo.
            </p>
          )}
          {idle.length > 0 && active.length > 0 && <p className="text-[13px] text-slate-600">Sin actividad en este periodo: {idle.map((r) => r.name).join(', ')}.</p>}

          <details className="group rounded-2xl border border-slate-200 bg-white">
            <summary className="flex items-center justify-between cursor-pointer list-none px-4 py-3 text-[13px] font-semibold text-slate-800">
              ¿Cómo se cuenta? <ChevronDown className="w-4 h-4 transition group-open:rotate-180" />
            </summary>
            <ul className="px-4 pb-4 space-y-2 text-[13px] text-slate-600 list-disc pl-8">
              <li><b>Pedidos cerrados:</b> cada pedido cuenta para una sola persona: quien lo creó a mano, quien lo confirmó en Konnexa o, si confirmó el cliente, la última persona que le escribió entre el pedido y la confirmación. Cuenta el día en que se confirmó.</li>
              <li><b>Confirmados a mano antes de esta función:</b> Konnexa no guardaba quién lo hacía. Si nadie le escribió al cliente en el chat, esos pedidos salen en «Sin asesor».</li>
              <li><b>Responde en:</b> lo que espera el cliente hasta que esa persona le contesta. Solo corre de 7 a. m. a 9 p. m. (hora de Colombia) y no cuenta los «ok, gracias».</li>
              <li><b>Esperan ahora:</b> chats asignados a esa persona que siguen sin respuesta, sin importar el periodo.</li>
              <li><b>Entregados:</b> de los pedidos que cerró y ya terminaron, cuántos se entregaron y no se devolvieron.</li>
              <li>Cada persona debe entrar con su propia cuenta. Si comparten una, todo queda a un solo nombre.</li>
            </ul>
          </details>
        </div>
      )}
    </div>
  );
}
