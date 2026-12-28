'use client';

// Analytics computed only from real data: orders, landings (visits) and settings.
import { orderStatusName } from '@/lib/order-status';
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ShoppingBag, TrendingUp, Receipt, CheckCircle2, XCircle, Package, Eye, BarChart3, ExternalLink } from 'lucide-react';
import { logiStore } from '@/lib/store';
import { CLOUD_SYNC_EVENT, useOrderFacts } from '@/lib/cloud';
import { confirmationRate, dateBounds, isConfirmedStatus } from '@/lib/order-filters';
import { isVoidStatus, type LandingPageConfig, type OrderItem, type OrderStatus } from '@/lib/types';

type Range = 'today' | '7d' | '30d' | 'all';
const RANGES: { id: Range; label: string; chart: number }[] = [
  { id: 'today', label: 'Hoy', chart: 1 },
  { id: '7d', label: '7 días', chart: 7 },
  { id: '30d', label: '30 días', chart: 30 },
  { id: 'all', label: 'Todo', chart: 30 },
];

const STATUS_COLOR: Record<OrderStatus, string> = {
  pending_call: 'bg-amber-400',
  calling: 'bg-sky-400',
  confirmed_by_voice: 'bg-emerald-500',
  needs_review: 'bg-indigo-400',
  unanswered: 'bg-slate-400',
  retry_scheduled: 'bg-purple-400',
  cancelled: 'bg-rose-400',
  shipped: 'bg-teal-500',
  admitted: 'bg-cyan-600',
  delivered: 'bg-green-600',
  returned: 'bg-orange-500',
  duplicate: 'bg-slate-300',
  no_coverage: 'bg-fuchsia-400',
};

const money = (v: number) => `$${Math.round(v).toLocaleString('es-CO')}`;
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');
const card = 'bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export default function AnalyticsDashboard() {
  const [landings, setLandings] = useState<LandingPageConfig[]>([]);
  const [range, setRange] = useState<Range>('30d');
  // The same days as the date filter in Pedidos ("7 días" = today and the 6 before).
  const from = dateBounds({ date: range, from: '', to: '' })[0]?.getTime() ?? null;
  const load = useOrderFacts('sales', from);
  const orders = load.orders;
  const ready = !load.loading && !load.error;

  useEffect(() => {
    const load = () => {
      setLandings(logiStore.getLandings());
    };
    load();
    window.addEventListener(CLOUD_SYNC_EVENT, load);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, load);
  }, []);

  const filtered = useMemo(() => (from === null ? orders : orders.filter((o) => Date.parse(o.createdAt) >= from)), [orders, from]);

  const active = filtered.filter((o) => !isVoidStatus(o.status));
  const revenue = active.reduce((s, o) => s + (o.totalAmount || 0), 0);
  const units = active.reduce((s, o) => s + (o.units || 0), 0);
  const confirmed = filtered.filter((o) => isConfirmedStatus(o.status)).length;
  const cancelled = filtered.filter((o) => isVoidStatus(o.status)).length;
  const totalViews = landings.reduce((s, l) => s + (l.viewsCount || 0), 0);

  const rate = confirmationRate(filtered);
  const decided = confirmed + cancelled;

  // Orders per day of the period ("Todo": the last 30 days)
  const daily = useMemo(() => {
    const span = RANGES.find((r) => r.id === range)!.chart;
    const days: { key: string; label: string; count: number; amount: number }[] = [];
    for (let i = span - 1; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      days.push({ key: d.toDateString(), label: d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }), count: 0, amount: 0 });
    }
    const byKey = new Map(days.map((d) => [d.key, d]));
    orders.forEach((o) => {
      const day = byKey.get(new Date(o.createdAt).toDateString());
      if (day) {
        day.count += 1;
        if (!isVoidStatus(o.status)) day.amount += o.totalAmount || 0;
      }
    });
    return days;
  }, [orders, range]);
  const maxDay = Math.max(1, ...daily.map((d) => d.count));

  const byStatus = useMemo(() => {
    const m = new Map<OrderStatus, number>();
    // A scheduled retry is one more "Pendiente".
    filtered.forEach((o) => {
      const st = o.status === 'retry_scheduled' ? 'pending_call' : o.status;
      m.set(st, (m.get(st) || 0) + 1);
    });
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [filtered]);

  const byLanding = useMemo(() => {
    return landings
      .map((l) => {
        const lo = filtered.filter((o) => o.landingPageId === l.id);
        const la = lo.filter((o) => !isVoidStatus(o.status));
        return { l, orders: lo.length, revenue: la.reduce((s, o) => s + o.totalAmount, 0), views: l.viewsCount || 0 };
      })
      .sort((a, b) => b.revenue - a.revenue || b.views - a.views);
  }, [landings, filtered]);

  const byCampaign = useMemo(() => {
    const m = new Map<string, { source: string; campaign: string; orders: number; revenue: number; confirmed: number; decided: number }>();
    filtered.forEach((o) => {
      const source = o.utmSource || 'directo';
      const campaign = o.utmCampaign || '—';
      const k = `${source}|${campaign}`;
      const row = m.get(k) || { source, campaign, orders: 0, revenue: 0, confirmed: 0, decided: 0 };
      row.orders += 1;
      if (!isVoidStatus(o.status)) row.revenue += o.totalAmount || 0;
      if (isConfirmedStatus(o.status)) row.confirmed += 1;
      if (isConfirmedStatus(o.status) || isVoidStatus(o.status)) row.decided += 1;
      m.set(k, row);
    });
    return Array.from(m.values()).sort((a, b) => b.revenue - a.revenue);
  }, [filtered]);

  // "Oferta extra" of the landing forms: how many saw it and took it.
  const extras = useMemo(() => {
    const m = new Map<string, { name: string; seen: number; taken: number; amount: number }>();
    filtered.forEach((o) => {
      if (!o.extraOffer) return;
      const row = m.get(o.landingPageId) || { name: landings.find((l) => l.id === o.landingPageId)?.productName || o.productName, seen: 0, taken: 0, amount: 0 };
      row.seen += 1;
      if (o.extraOffer.taken) {
        row.taken += 1;
        if (!isVoidStatus(o.status)) row.amount += o.extraOffer.price;
      }
      m.set(o.landingPageId, row);
    });
    return Array.from(m, ([id, r]) => ({ id, ...r })).sort((a, b) => b.amount - a.amount || b.seen - a.seen);
  }, [filtered, landings]);

  const stats = [
    { label: 'Pedidos', value: filtered.length.toLocaleString('es-CO'), hint: 'en el periodo', Icon: ShoppingBag },
    { label: 'Ventas', value: money(revenue), hint: 'sin cancelados', Icon: TrendingUp },
    { label: 'Ticket medio', value: active.length ? money(revenue / active.length) : '—', hint: 'por pedido', Icon: Receipt },
    { label: 'Confirmados', value: rate === null ? '—' : pct(confirmed, decided), hint: `${confirmed} de ${decided} ya decididos`, Icon: CheckCircle2 },
    { label: 'Cancelados', value: pct(cancelled, decided), hint: `${cancelled} de ${decided} ya decididos`, Icon: XCircle },
    { label: 'Unidades', value: units.toLocaleString('es-CO'), hint: 'vendidas', Icon: Package },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 tracking-tight">Rendimiento de tus ventas</h2>
          <p className="text-sm text-slate-500 mt-0.5">Calculado con tus pedidos y visitas reales.</p>
        </div>
        <div className="inline-flex bg-slate-200/60 p-1 rounded-xl text-[13px] font-medium">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => setRange(r.id)}
              className={`px-3 py-1.5 rounded-lg transition ${range === r.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {load.loading && (
        <div role="status" className={`${card} p-8 text-center text-sm text-slate-600`}>
          Sumando los pedidos del periodo…
        </div>
      )}
      {!load.loading && load.error && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2">
          No se cargaron los pedidos.{' '}
          <button type="button" onClick={load.retry} className="font-semibold underline">
            Reintentar
          </button>
        </p>
      )}

      {ready && orders.length === 0 && range === 'all' && (
        <div className={`${card} p-8 text-center`}>
          <BarChart3 className="w-8 h-8 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">Todavía no hay pedidos</h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Las métricas aparecerán aquí en cuanto lleguen pedidos desde tus landings. Para ver de qué campaña viene cada venta, añade
            <code className="mx-1 px-1 rounded bg-slate-100">utm_source</code>y<code className="mx-1 px-1 rounded bg-slate-100">utm_campaign</code>
            a los enlaces de tus anuncios.
          </p>
        </div>
      )}

      {ready && (
        <>
      <section className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {stats.map(({ label, value, hint, Icon }) => (
          <div key={label} className={`${card} p-4`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[13px] font-medium text-slate-500">{label}</span>
              <Icon className="w-4 h-4 text-slate-400" />
            </div>
            <div className="text-xl font-bold tracking-tight text-slate-900 tabular-nums">{value}</div>
            <p className="text-xs text-slate-400 mt-0.5">{hint}</p>
          </div>
        ))}
      </section>

      <div className="grid lg:grid-cols-3 gap-6">
        <section className={`${card} p-5 lg:col-span-2 min-w-0 overflow-hidden flex flex-col`}>
          <h3 className="text-[15px] font-semibold text-slate-900 mb-4">
            Pedidos por día{range === 'all' && <span className="font-normal text-slate-400"> · últimos 30 días</span>}
          </h3>
          <div className="flex items-end gap-px sm:gap-1.5 h-44 lg:h-auto lg:min-h-44 lg:flex-1 min-w-0">
            {daily.map((d, i) => (
              <div key={d.key} className="flex-1 h-full flex flex-col items-center gap-1 min-w-0" title={`${d.label}: ${d.count} pedidos · ${money(d.amount)}`}>
                <span className="hidden sm:block text-[10.5px] text-slate-500 tabular-nums">{d.count || ''}</span>
                <div className="w-full flex-1 min-h-0 flex items-end">
                  <div className="w-full rounded-t-md bg-brand-navy/80" style={{ height: `${(d.count / maxDay) * 100}%`, minHeight: d.count ? 4 : 1, opacity: d.count ? 1 : 0.15 }} />
                </div>
                {/* Many days: only every 5th is labeled, so the labels fit. */}
                <span className={`text-[10px] text-slate-400 whitespace-nowrap ${daily.length > 10 && i % 5 !== 0 ? 'invisible w-0' : ''}`}>{d.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className={`${card} p-5`}>
          <h3 className="text-[15px] font-semibold text-slate-900 mb-4">Estado de los pedidos</h3>
          {byStatus.length === 0 ? (
            <p className="text-sm text-slate-500">Sin pedidos en este periodo.</p>
          ) : (
            <div className="space-y-3">
              {byStatus.map(([st, n]) => (
                <div key={st}>
                  <div className="flex justify-between text-[13px] mb-1">
                    <span className="text-slate-700">{orderStatusName(st)}</span>
                    <span className="text-slate-500 tabular-nums">{n} · {pct(n, filtered.length)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div className={`h-full rounded-full ${STATUS_COLOR[st] || 'bg-slate-400'}`} style={{ width: `${(n / filtered.length) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className={card}>
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h3 className="text-[15px] font-semibold text-slate-900">Por landing</h3>
          <span className="text-xs text-slate-500 inline-flex items-center gap-1"><Eye className="w-3.5 h-3.5" /> {totalViews.toLocaleString('es-CO')} visitas en total</span>
        </div>
        {byLanding.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-slate-500">Aún no tienes landings.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-500 bg-slate-50/70 border-y border-slate-200/80">
                  <th className="text-left font-medium px-5 py-2.5">Landing</th>
                  <th className="text-right font-medium px-3 py-2.5">Visitas</th>
                  <th className="text-right font-medium px-3 py-2.5">Pedidos</th>
                  <th className="text-right font-medium px-3 py-2.5">Conversión</th>
                  <th className="text-right font-medium px-5 py-2.5">Ventas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byLanding.map(({ l, orders: n, revenue: r, views }) => (
                  <tr key={l.id}>
                    <td className="px-5 py-3">
                      <Link href={`/landings/editor/${l.id}`} className="font-medium text-slate-900 hover:underline">{l.productName}</Link>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-600">{views.toLocaleString('es-CO')}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-600">{n}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-600">{pct(n, views)}</td>
                    <td className="px-5 py-3 text-right tabular-nums font-semibold text-slate-900">{money(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="px-5 py-3 text-[11px] text-slate-400 border-t border-slate-100">Las visitas se cuentan una vez por persona y sesión. La conversión usa los pedidos del periodo elegido.</p>
      </section>

      {extras.length > 0 && (
        <section className={`${card} p-5`}>
          <h3 className="text-[15px] font-semibold text-slate-900">Oferta extra</h3>
          <p className="text-xs text-slate-500 mt-0.5">Pedidos que marcaron la casilla del formulario, y lo que sumó (sin cancelados).</p>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {extras.map((x) => (
              <li key={x.id} className="py-2.5 flex flex-wrap justify-between gap-x-4 gap-y-0.5">
                <span className="font-medium text-slate-900 min-w-0 break-words">{x.name}</span>
                <span className="text-slate-600 tabular-nums">
                  La aceptaron {x.taken} de {x.seen} ({pct(x.taken, x.seen)}) · <b className="text-slate-900">+{money(x.amount)}</b>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={card}>
        <div className="px-5 pt-5 pb-3">
          <h3 className="text-[15px] font-semibold text-slate-900">Por campaña (UTM)</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Añade <code className="px-1 rounded bg-slate-100">?utm_source=facebook&utm_campaign=nombre</code> al enlace de cada anuncio.
          </p>
        </div>
        {byCampaign.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-slate-500">Sin pedidos en este periodo.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-500 bg-slate-50/70 border-y border-slate-200/80">
                  <th className="text-left font-medium px-5 py-2.5">Fuente</th>
                  <th className="text-left font-medium px-3 py-2.5">Campaña</th>
                  <th className="text-right font-medium px-3 py-2.5">Pedidos</th>
                  <th className="text-right font-medium px-3 py-2.5">Confirmados</th>
                  <th className="text-right font-medium px-5 py-2.5">Ventas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byCampaign.map((c) => (
                  <tr key={`${c.source}|${c.campaign}`}>
                    <td className="px-5 py-3 font-medium text-slate-900">{c.source}</td>
                    <td className="px-3 py-3 text-slate-600">{c.campaign}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-600">{c.orders}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-600">{pct(c.confirmed, c.decided)}</td>
                    <td className="px-5 py-3 text-right tabular-nums font-semibold text-slate-900">{money(c.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={`${card} p-5 flex flex-col sm:flex-row sm:items-center gap-4`}>
        <span className="w-10 h-10 rounded-xl bg-[#0866FF] text-white font-bold flex items-center justify-center flex-shrink-0">f</span>
        <div className="flex-1">
          <h3 className="text-[15px] font-semibold text-slate-900">Píxel de Meta</h3>
          <p className="text-sm text-slate-500">
            Tus píxeles y las landings donde funcionan están en{' '}
            <a href="/pixeles" className="font-semibold text-brand-navy hover:underline">Píxeles</a>. Las conversiones y el costo por compra los ves en Meta Ads Manager.
          </p>
        </div>
        <a
          href="https://business.facebook.com/events_manager2"
          target="_blank"
          rel="noreferrer"
          className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:border-slate-300 inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          Events Manager <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </section>
        </>
      )}
    </div>
  );
}
