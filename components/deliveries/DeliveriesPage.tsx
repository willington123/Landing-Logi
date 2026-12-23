'use client';

// /entregas: where orders come back, by city, carrier and product. Numbers: lib/deliveries.ts.
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { CLOUD_SYNC_EVENT, pullFromCloud, useAllOrders } from '@/lib/cloud';
import { carrierGaps, deliveryReport, MIN_ENDED, sortRows, STALE_DAYS, type DeliveryRow, type Dim, type Sort } from '@/lib/deliveries';
import { logiStore } from '@/lib/store';
import type { LandingPageConfig, OrderItem } from '@/lib/types';

const RANGES = [
  { id: '30', label: 'Últimos 30 días' },
  { id: '90', label: 'Últimos 90 días' },
  { id: 'all', label: 'Todo' },
];
const DIMS: { id: Dim; label: string }[] = [
  { id: 'city', label: 'Ciudades' },
  { id: 'carrier', label: 'Transportadoras' },
  { id: 'product', label: 'Productos' },
];
const SORTS: { id: Sort; label: string }[] = [
  { id: 'returned', label: 'Más devueltos' },
  { id: 'rate', label: 'Mayor % devuelto' },
  { id: 'ended', label: 'Más pedidos' },
];
const PAGE = 20;
const n = (v: number) => v.toLocaleString('es-CO');
const money = (v: number) => `$${Math.round(v).toLocaleString('es-CO')}`;
const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)} %`);
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;
const card = 'rounded-2xl border border-slate-200 bg-white';

function Row({ r, dim }: { r: DeliveryRow; dim: Dim }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const parts = all ? r.parts : r.parts.slice(0, 8);
  return (
    <li>
      <button type="button" aria-expanded={open} disabled={!r.ended} onClick={() => setOpen(!open)} className="w-full text-left px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center gap-x-5 gap-y-2 enabled:hover:bg-slate-50">
        <span className="min-w-0 flex-1 basis-1/2">
          <span className="block text-sm font-semibold text-slate-900 break-words">{r.name}</span>
          {r.high && <span className="inline-block mt-1 rounded-full bg-red-50 text-red-700 px-2 py-0.5 text-[12px] font-semibold">Devuelve más de lo normal</span>}
          {!r.enough && <span className="block text-[12px] text-slate-500">{r.ended ? 'Pocos pedidos para sacar conclusiones' : 'Ninguno terminado todavía'}</span>}
        </span>
        <span className="text-right sm:order-last sm:w-24 shrink-0">
          <span className={`block text-lg font-semibold tabular-nums ${r.high ? 'text-red-700' : r.enough ? 'text-slate-900' : 'text-slate-500'}`}>{pct(r.rate)}</span>
          <span className="block text-[12px] text-slate-500">devuelto</span>
        </span>
        <span className="w-full sm:w-80 shrink-0">
          <span className="flex h-2 rounded-full bg-slate-100 overflow-hidden" aria-hidden>
            <span className="bg-emerald-500" style={{ width: `${r.ended ? (r.delivered / r.ended) * 100 : 0}%` }} />
            <span className="bg-orange-500" style={{ width: `${(r.rate || 0) * 100}%` }} />
          </span>
          <span className="mt-1.5 flex flex-wrap gap-x-3 text-[12px] text-slate-600">
            <span>{plural(r.delivered, 'entregado', 'entregados')}</span>
            <span>{plural(r.returned, 'devuelto', 'devueltos')}</span>
            {r.moving > 0 && <span>{n(r.moving)} en camino</span>}
          </span>
        </span>
        <ChevronDown className={`hidden sm:block w-4 h-4 text-slate-400 shrink-0 transition sm:order-last ${open ? 'rotate-180' : ''} ${r.ended ? '' : 'invisible'}`} />
      </button>
      {open && (
        <div className="px-4 sm:px-5 pb-4 bg-slate-50/70 border-t border-slate-100 pt-3">
          <p className="text-[12px] font-semibold text-slate-700 mb-1.5">{dim === 'city' ? 'Por transportadora' : 'Por ciudad'}</p>
          <ul className="divide-y divide-slate-200/70 text-[13px]">
            {parts.map((p) => (
              <li key={p.key} className="py-1.5 flex justify-between gap-3">
                <span className="min-w-0 break-words text-slate-800">{p.name}</span>
                <span className="shrink-0 tabular-nums text-slate-700">
                  {n(p.returned)} de {n(p.ended)} {p.returned === 1 ? 'devuelto' : 'devueltos'}
                  {p.ended >= MIN_ENDED && <b className="ml-2 text-slate-900">{pct(p.returned / p.ended)}</b>}
                </span>
              </li>
            ))}
          </ul>
          {r.parts.length > parts.length && (
            <button type="button" onClick={() => setAll(true)} className="mt-1 h-9 text-[13px] font-semibold text-slate-900 underline">
              Ver las {r.parts.length}
            </button>
          )}
          {r.lost > 0 && <p className="mt-2 text-[12px] text-slate-600">Ventas devueltas: {money(r.lost)}</p>}
        </div>
      )}
    </li>
  );
}

export default function DeliveriesPage() {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [landings, setLandings] = useState<LandingPageConfig[]>([]);
  const [range, setRange] = useState('90');
  const [dim, setDim] = useState<Dim>('city');
  const [sort, setSort] = useState<Sort>('returned');
  const [max, setMax] = useState(PAGE);
  const load = useAllOrders();

  useEffect(() => {
    const read = () => {
      setOrders(logiStore.getOrders());
      setLandings(logiStore.getLandings());
    };
    read();
    window.addEventListener(CLOUD_SYNC_EVENT, read);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, read);
  }, []);

  const rep = useMemo(() => {
    let since: number | null = null;
    if (range !== 'all') {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - Number(range) + 1);
      since = d.getTime();
    }
    return deliveryReport(orders, landings, since);
  }, [orders, landings, range]);
  const rows = useMemo(() => sortRows(rep[dim], sort), [rep, dim, sort]);

  const { total } = rep;
  const highs = [...rep.city, ...rep.carrier, ...rep.product].filter((r) => r.high);
  const notes = [
    ...carrierGaps(rep.city).slice(0, 2).map((g) => `En ${g.city}, ${g.worst.name} devuelve ${pct(g.worst.returned / g.worst.ended)} de los pedidos y ${g.best.name} ${pct(g.best.returned / g.best.ended)}. Prueba a despachar allá por ${g.best.name}.`),
    ...sortRows(highs, 'returned').slice(0, 3).map((r) => `${r.name}: se devolvieron ${n(r.returned)} de ${n(r.ended)} (${pct(r.rate)}). En toda tu tienda es ${pct(total.rate)}.`),
  ];
  const left = total.ended + total.moving;

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600 max-w-xl">En qué ciudades, con qué transportadoras y en qué productos se te devuelven más pedidos.</p>
      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0" role="group" aria-label="Periodo">
        {RANGES.map((r) => (
          <button key={r.id} aria-pressed={range === r.id} onClick={() => setRange(r.id)} className={`h-10 px-4 rounded-full text-[13px] font-medium whitespace-nowrap ${range === r.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            {r.label}
          </button>
        ))}
      </div>

      {load.error && !load.loading && (
        <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
          No se cargaron todos los pedidos: las cifras pueden estar incompletas.{' '}
          <button type="button" onClick={() => pullFromCloud()} className="font-semibold underline">
            Reintentar
          </button>
        </p>
      )}

      {load.loading ? (
        <div role="status" className={`${card} p-8 text-center text-sm text-slate-600`}>
          Cargando todos tus pedidos…
        </div>
      ) : (
        <>
          {left > 0 && (
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                ['Devueltos', pct(total.rate), total.ended ? `${n(total.returned)} de ${n(total.ended)} terminados` : 'ninguno terminado'],
                ['Entregados', n(total.delivered), 'pedidos'],
                ['En camino', n(total.moving), 'sin resultado todavía'],
                ['Ventas devueltas', money(total.lost), 'valor de esos pedidos'],
              ].map(([k, v, hint]) => (
                <div key={k} className={`${card} p-4 min-w-0`}>
                  <dt className="text-[13px] text-slate-600">{k}</dt>
                  <dd className="mt-1 text-xl sm:text-2xl font-semibold text-slate-900 break-words">{v}</dd>
                  <dd className="text-[12px] text-slate-500">{hint}</dd>
                </div>
              ))}
            </dl>
          )}

          {rep.stale > 0 && (
            <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-950">
              <b>{plural(rep.stale, 'pedido salió', 'pedidos salieron')} hace más de {STALE_DAYS} días y no {rep.stale === 1 ? 'dice' : 'dicen'} cómo {rep.stale === 1 ? 'terminó' : 'terminaron'}.</b> Márcalos como Entregado o Devuelto para que estas cifras sean confiables.{' '}
              <Link href="/orders" className="font-semibold underline">
                Ir a Pedidos
              </Link>
            </p>
          )}

          {total.ended === 0 ? (
            <div className={`${card} p-8 text-center space-y-2`}>
              <p className="text-base font-semibold text-slate-900">Todavía no hay pedidos terminados{range === 'all' ? '' : ' en este periodo'}</p>
              <p className="text-sm text-slate-600 max-w-md mx-auto">Este reporte cuenta los pedidos marcados como Entregado o Devuelto. Se marcan solos si tu transportadora o tu app de envíos le avisa a Konnexa; si no, cámbialos en Pedidos.</p>
            </div>
          ) : (
            <>
              {notes.length > 0 && (
                <section className={`${card} p-4 sm:p-5`}>
                  <h2 className="text-[15px] font-semibold text-slate-900">Lo que más te conviene revisar</h2>
                  <ul className="mt-2 space-y-1.5 text-sm text-slate-700 list-disc pl-5">
                    {notes.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </section>
              )}

              <section className={`${card} overflow-hidden`}>
                <div className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100">
                  <div className="flex w-full sm:w-auto rounded-xl bg-slate-100 p-1 text-[13px] font-semibold" role="group" aria-label="Ver por">
                    {DIMS.map((d) => (
                      <button key={d.id} aria-pressed={dim === d.id} onClick={() => (setDim(d.id), setMax(PAGE))} className={`flex-1 sm:flex-none h-9 px-3 rounded-lg ${dim === d.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>
                        {d.label}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-[13px] text-slate-600">
                    Ordenar
                    <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900">
                      {SORTS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {dim === 'carrier' && rep.noCarrier > 0 && <p className="px-4 sm:px-5 py-3 text-[13px] text-slate-600 bg-slate-50 border-b border-slate-100">{plural(rep.noCarrier, 'pedido terminado no tiene', 'pedidos terminados no tienen')} anotada la transportadora y no {rep.noCarrier === 1 ? 'cuenta' : 'cuentan'} en esta lista.</p>}
                {rows.length ? (
                  <ul className="divide-y divide-slate-100">
                    {rows.slice(0, max).map((r) => (
                      <Row key={`${dim}${r.key}`} r={r} dim={dim} />
                    ))}
                  </ul>
                ) : (
                  <p className="p-5 text-sm text-slate-600">{dim === 'carrier' ? 'Ningún pedido tiene la transportadora anotada.' : 'No hay datos para esta lista.'}</p>
                )}
                {rows.length > max && (
                  <button onClick={() => setMax(max + 50)} className="w-full h-12 border-t border-slate-100 text-[13px] font-semibold text-slate-900 hover:bg-slate-50">
                    Ver más ({n(rows.length - max)})
                  </button>
                )}
              </section>
            </>
          )}

          <details className={`group ${card}`}>
            <summary className="flex items-center justify-between cursor-pointer list-none px-4 py-3 text-[13px] font-semibold text-slate-800">
              ¿Cómo se cuenta? <ChevronDown className="w-4 h-4 transition group-open:rotate-180" />
            </summary>
            <ul className="pl-8 pr-4 pb-4 space-y-2 text-[13px] text-slate-600 list-disc">
              <li>El porcentaje sale de los pedidos <b>ya terminados</b>: devueltos entre entregados más devueltos. Los que van en camino no cuentan todavía.</li>
              <li>El periodo es por la fecha en que se hizo el pedido. Los más recientes pueden cambiar el resultado cuando terminen.</li>
              <li>Con menos de {MIN_ENDED} pedidos terminados, el porcentaje puede ser casualidad: por eso sale en gris y no genera avisos.</li>
              <li>«Devuelve más de lo normal» quiere decir 30 % o más, y al menos una vez y media lo de toda tu tienda.</li>
              <li>«Ventas devueltas» es lo que valían esos pedidos. No incluye lo que pagaste de flete.</li>
              <li>Un pedido con varios productos de Shopify cuenta en cada uno de ellos.</li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
