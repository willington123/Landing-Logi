'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Plus, Save, Trash2 } from 'lucide-react';
import {
  DEFAULT_SWING,
  EMPTY_DROP,
  EMPTY_LANDING,
  dropResult,
  landingResult,
  level,
  scenario,
  type CalcKind,
  type DropCalc,
  type LandingCalc,
  type LandingSide,
  type Level,
  type SavedCalc,
} from '@/lib/calculator';
import type { ProfitData } from './ProfitPage';
import { Card, MoneyInput, api, btnPrimary, cop, inputCls, labelCls, moneyText, moneyValue, pctTxt, roasTxt } from './profit-ui';

const LEVEL: Record<Level, { text: string; cls: string }> = {
  bad: { text: 'Riesgo alto', cls: 'bg-red-50 text-red-700' },
  fair: { text: 'Regular', cls: 'bg-amber-50 text-amber-800' },
  good: { text: 'Óptimo', cls: 'bg-emerald-50 text-emerald-700' },
};
const color = (l: Level | null) => (l === 'bad' ? 'text-red-600' : l === 'fair' ? 'text-amber-700' : l === 'good' ? 'text-emerald-700' : 'text-slate-900');
const n1 = (v: number) => v.toLocaleString('es-CO', { maximumFractionDigits: 1 });

// A number with its unit. Keeps what is being typed («12,» or empty) and gives the number.
function NumInput({ value, onChange, unit, id, label, max }: { value: number; onChange: (v: number) => void; unit?: string; id?: string; label?: string; max?: number }) {
  const [text, setText] = useState(String(value).replace('.', ','));
  const read = (t: string) => Math.min(max ?? Infinity, Number(t.replace(',', '.')) || 0);
  useEffect(() => {
    setText((t) => (read(t) === value ? t : String(value).replace('.', ',')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className="relative">
      <input
        id={id}
        aria-label={label}
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d.,]/g, '').slice(0, 9);
          setText(t);
          onChange(read(t));
        }}
        onBlur={() => setText(String(value).replace('.', ','))}
        className={`${inputCls} tabular-nums ${unit ? 'pr-9' : ''}`}
      />
      {unit && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-slate-400">{unit}</span>}
    </div>
  );
}

export default function CalculatorTab({ data }: { data: ProfitData | null }) {
  const [kind, setKind] = useState<CalcKind>('landing');
  const [names, setNames] = useState<Record<CalcKind, string>>({ landing: '', drop: '' });
  const [ids, setIds] = useState<Record<CalcKind, string | null>>({ landing: null, drop: null });
  const [landing, setLanding] = useState<LandingCalc>(EMPTY_LANDING);
  const [drop, setDrop] = useState<DropCalc>(EMPTY_DROP);
  const [saved, setSaved] = useState<SavedCalc[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const name = names[kind];
  const id = ids[kind];

  useEffect(() => {
    api<{ calcs: SavedCalc[] }>('/api/profit/calculator')
      .then((d) => setSaved(d.calcs))
      .catch((e) => {
        setSaved([]);
        setMsg({ ok: false, text: `No se pudieron leer los productos guardados: ${e.message}` });
      });
  }, []);

  const start = (k: CalcKind, c: SavedCalc | null) => {
    setKind(k);
    setMsg(null);
    setNames((v) => ({ ...v, [k]: c?.name || '' }));
    setIds((v) => ({ ...v, [k]: c?.id || null }));
    if (k === 'landing') setLanding((c?.data as LandingCalc) || EMPTY_LANDING);
    else setDrop((c?.data as DropCalc) || EMPTY_DROP);
    if (c) top.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const save = async (copy = false) => {
    setBusy(true);
    setMsg(null);
    try {
      const d = await api<{ calc: SavedCalc; calcs: SavedCalc[] }>('/api/profit/calculator', {
        method: 'POST',
        body: JSON.stringify({ id: copy ? undefined : id, kind, name, data: kind === 'landing' ? landing : drop }),
      });
      setSaved(d.calcs);
      setIds((v) => ({ ...v, [kind]: d.calc.id }));
      setMsg({ ok: true, text: 'Guardado.' });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c: SavedCalc) => {
    if (!window.confirm(`¿Borrar «${c.name}» de la calculadora?`)) return;
    setMsg(null);
    try {
      const d = await api<{ calcs: SavedCalc[] }>(`/api/profit/calculator?id=${encodeURIComponent(c.id)}`, { method: 'DELETE' });
      setSaved(d.calcs);
      setIds((v) => (v[c.kind] === c.id ? { ...v, [c.kind]: null } : v));
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  // What Costos already knows about a product of the store.
  const bring = (productId: string) => {
    const p = data?.products.find((x) => x.id === productId);
    if (!p || !data) return;
    const { productCosts, shipping, returnShipping, deliveryRate } = data.config;
    const cost = productCosts[p.id] || 0;
    setNames((v) => ({ ...v, [kind]: p.name }));
    setIds((v) => ({ ...v, [kind]: null }));
    if (kind === 'landing') {
      const fill = (s: LandingSide) => ({ ...s, unitCost: cost || s.unitCost, shipping: shipping || s.shipping });
      setLanding((l) => ({ goal: fill(l.goal), actual: { ...fill(l.actual), returns: Math.round(100 - deliveryRate) } }));
    } else setDrop((d) => ({ ...d, cost: cost || d.cost, shipping: shipping || d.shipping, returnCost: returnShipping || d.returnCost, delivered: deliveryRate }));
    setMsg({ ok: true, text: cost ? 'Traje lo que tienes en Costos. Revisa el precio y la pauta.' : 'Este producto no tiene costo guardado en Costos: escríbelo aquí.' });
  };

  return (
    <div className="space-y-5">
      <div ref={top} className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de producto">
        {(
          [
            ['landing', 'Landing', 'Tu producto, con meta y dato actual'],
            ['drop', 'Dropshipping', 'Un lote de pedidos, hasta que se cobran'],
          ] as const
        ).map(([k, t, sub]) => (
          <button
            key={k}
            role="radio"
            aria-checked={kind === k}
            onClick={() => {
              setKind(k);
              setMsg(null);
            }}
            className={`flex-1 min-w-[150px] sm:flex-none sm:w-64 text-left rounded-2xl border px-4 py-3 ${kind === k ? 'border-slate-900 bg-white ring-1 ring-slate-900' : 'border-slate-200 bg-white hover:border-slate-300'}`}
          >
            <span className="block text-[14px] font-semibold text-slate-900">{t}</span>
            <span className="block text-[12px] text-slate-500">{sub}</span>
          </button>
        ))}
      </div>

      <Card>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="k-name">
              Producto
            </label>
            <input id="k-name" value={name} maxLength={80} onChange={(e) => setNames((v) => ({ ...v, [kind]: e.target.value }))} placeholder="Ej.: Smartwatch duo" className={inputCls} />
          </div>
          {data && data.products.length > 0 && (
            <div>
              <label className={labelCls} htmlFor="k-bring">
                Traer costos de un producto de tu tienda
              </label>
              <select id="k-bring" value="" onChange={(e) => bring(e.target.value)} className={inputCls}>
                <option value="">Elige un producto…</option>
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button onClick={() => save()} disabled={busy || !name.trim()} className={btnPrimary}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {id ? 'Guardar cambios' : 'Guardar producto'}
          </button>
          {id && (
            <button onClick={() => save(true)} disabled={busy || !name.trim()} className="h-10 px-4 rounded-xl border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              Guardar como copia
            </button>
          )}
          <button onClick={() => start(kind, null)} className="h-10 px-3 rounded-xl text-[13px] font-semibold text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Empezar de cero
          </button>
          {msg && (
            <p role="status" className={`text-[13px] ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>
              {msg.text}
            </p>
          )}
        </div>
      </Card>

      {kind === 'landing' ? <LandingForm value={landing} onChange={setLanding} /> : <DropForm value={drop} onChange={setDrop} />}

      <Card title="Productos guardados">
        {!saved ? (
          <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
        ) : !saved.length ? (
          <p className="text-[13px] text-slate-500">Guarda un producto para compararlo con otros y volver a él cuando cambien tus números.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {saved.map((c) => {
              const r = c.kind === 'landing' ? landingResult((c.data as LandingCalc).actual).delivered : dropResult(c.data as DropCalc);
              return (
                <div key={c.id} className={`flex items-center gap-2 py-1 ${ids[c.kind] === c.id ? 'bg-slate-50 -mx-2 px-2 rounded-lg' : ''}`}>
                  <button onClick={() => start(c.kind, c)} className="flex-1 min-w-0 flex items-center gap-3 py-2 text-left">
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] font-semibold text-slate-900 truncate">{c.name}</span>
                      <span className="block text-[12px] text-slate-500">
                        {c.kind === 'landing' ? 'Landing' : 'Dropshipping'} · {new Date(c.at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' })}
                      </span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className={`block text-[14px] font-bold tabular-nums ${color(level(r?.pct ?? null))}`}>{pctTxt(r?.pct)}</span>
                      <span className="block text-[11px] text-slate-500">margen por entregado</span>
                    </span>
                  </button>
                  <button onClick={() => remove(c)} aria-label={`Borrar ${c.name}`} className="h-10 w-10 shrink-0 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 inline-flex items-center justify-center">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------- landing ----------

const FIELDS: { key: keyof LandingSide; label: string; unit?: string }[] = [
  { key: 'price', label: 'Precio de venta' },
  { key: 'unitCost', label: 'Costo por unidad' },
  { key: 'units', label: 'Unidades de la oferta', unit: 'un.' },
  { key: 'cpa', label: 'Pauta por pedido (CPA)' },
  { key: 'rejects', label: 'Tasa de rechazo', unit: '%' },
  { key: 'returns', label: 'Devolución', unit: '%' },
  { key: 'shipping', label: 'Flete' },
  { key: 'fulfillment', label: 'Fulfillment' },
  { key: 'tracking', label: 'Seguimiento, CRM y mensajes' },
];
const SIDES = [
  ['goal', 'Meta'],
  ['actual', 'Actual'],
] as const;
const ROW = 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 sm:gap-4 items-center';

function LandingForm({ value, onChange }: { value: LandingCalc; onChange: (v: LandingCalc) => void }) {
  const r = { goal: landingResult(value.goal), actual: landingResult(value.actual) };
  const set = (side: 'goal' | 'actual', key: keyof LandingSide, v: number) => onChange({ ...value, [side]: { ...value[side], [key]: v } });
  const head = (
    <div className={`${ROW} text-[12px] font-semibold text-slate-500`}>
      <span />
      {SIDES.map(([s, t]) => (
        <span key={s}>{t}</span>
      ))}
    </div>
  );
  const line = (label: string, get: (s: (typeof r)['goal']) => React.ReactNode, strong = false) => (
    <div className={`${ROW} py-2 text-[13px] tabular-nums ${strong ? 'font-bold text-slate-900' : 'text-slate-600'}`}>
      <span>{label}</span>
      {SIDES.map(([s]) => (
        <span key={s}>{get(r[s])}</span>
      ))}
    </div>
  );
  const margin = (m: number, p: number | null, has: boolean) => (has ? <span className={color(level(p))}>{cop(m)}</span> : '—');
  const has = { goal: value.goal.price > 0, actual: value.actual.price > 0 };

  return (
    <div className="grid lg:grid-cols-2 gap-5 items-start">
      <Card title="Tus números">
        <p className="text-[12px] text-slate-500 mb-3">En «Meta» pon lo que quieres lograr y en «Actual» lo que te está pasando.</p>
        {head}
        <div className="mt-2 space-y-2">
          {FIELDS.map((f) => (
            <div key={f.key} className={ROW}>
              <span className="text-[13px] text-slate-700 leading-tight">{f.label}</span>
              {SIDES.map(([s, t]) =>
                f.unit ? (
                  <NumInput key={s} label={`${f.label}, ${t}`} unit={f.unit} max={f.unit === '%' ? 100 : 1000} value={value[s][f.key]} onChange={(v) => set(s, f.key, v)} />
                ) : (
                  <div key={s}>
                    <label htmlFor={`l-${f.key}-${s}`} className="sr-only">{`${f.label}, ${t}`}</label>
                    <MoneyInput id={`l-${f.key}-${s}`} value={moneyText(value[s][f.key])} onChange={(v) => set(s, f.key, moneyValue(v))} />
                  </div>
                ),
              )}
            </div>
          ))}
        </div>
      </Card>

      <div className="space-y-5">
        <Card title="Tu modelo">
          {head}
          <div className="mt-1 divide-y divide-slate-100">
            {line('Producto', (x) => cop(x.product))}
            {line('Pauta ajustada con rechazo', (x) => cop(x.cpa))}
            {line('Flete ajustado con devolución', (x) => cop(x.shipping))}
            {line('Otros ajustados con devolución', (x) => cop(x.others))}
            {line('Total costo', (x) => cop(x.total), true)}
            {line('MC (margen)', (x) => margin(x.margin, x.pct, x === r.goal ? has.goal : has.actual), true)}
            {line('% MC', (x) => pctTxt(x.pct), true)}
          </div>
        </Card>
        <Card title="Por cada pedido entregado y pagado">
          {head}
          <div className="mt-1 divide-y divide-slate-100">
            {line('Costo real', (x) => cop(x.delivered?.cost))}
            {line('Te queda', (x) => (x.delivered ? margin(x.delivered.margin, x.delivered.pct, x === r.goal ? has.goal : has.actual) : '—'), true)}
            {line('% del precio', (x) => pctTxt(x.delivered?.pct), true)}
          </div>
          <p className="mt-3 text-[12px] text-slate-500">
            Da menos que tu modelo porque aquí los pedidos entregados pagan todo lo que se pierde: la pauta de los rechazados y devueltos, y los fletes que volvieron. Con 50% de
            devolución, cada entrega carga con 2 fletes, no con 1,5. No incluye lo que te cobren aparte por la devolución.
          </p>
        </Card>
      </div>
    </div>
  );
}

// ---------- dropshipping ----------

const COSTS = [
  ['product', 'Producto'],
  ['ads', 'Pauta'],
  ['shipping', 'Flete de envío'],
  ['returns', 'Devoluciones'],
  ['handling', 'Logístico fijo'],
  ['extra', 'Empaque y regalos'],
] as const;

function DropForm({ value: d, onChange }: { value: DropCalc; onChange: (v: DropCalc) => void }) {
  const [swing, setSwing] = useState(DEFAULT_SWING);
  const r = dropResult(d);
  const ready = d.price > 0 && r.delivered > 0;
  const lv = ready ? level(r.pct) : null;
  const set = (k: keyof DropCalc, v: number) => onChange({ ...d, [k]: v });
  const money = (k: keyof DropCalc, label: string, hint?: string) => (
    <div>
      <label className={labelCls} htmlFor={`d-${k}`}>
        {label}
      </label>
      <MoneyInput id={`d-${k}`} value={moneyText(d[k])} onChange={(v) => set(k, moneyValue(v))} />
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
  const alerts = !ready
    ? []
    : [
        r.margin < 0 && `Con estos números pierdes ${cop(-r.margin)} en ${n1(d.orders)} pedidos.`,
        r.pct !== null && r.margin >= 0 && r.pct < 0.1 && 'El margen es muy bajo: si bajan un poco las entregas, pierdes.',
        d.cancelled >= 15 && `Se cancelan muchos pedidos: ${cop(r.lostInCancelled)} de pauta no llegan a despacharse.`,
        d.delivered < 50 && 'Llegan menos de la mitad de los envíos.',
        r.returned > 0 && r.total > 0 && r.lostInReturns / r.total >= 0.15 && `Las devoluciones se llevan ${cop(r.lostInReturns)} en fletes.`,
        r.adsShare !== null && r.adsShare > 0.3 && `La pauta se lleva el ${pctTxt(r.adsShare)} de lo que recaudas. Lo ideal es menos del 30%.`,
        d.cost > 0 && d.price / d.cost < 2 && `Vendes a ${n1(d.price / d.cost)} veces el costo. Lo ideal es 2,5 o más.`,
      ].filter(Boolean);

  return (
    <div className="grid lg:grid-cols-2 gap-5 items-start">
      <Card title="Tus números">
        <div className="grid grid-cols-2 gap-3">
          {money('cost', 'Costo del producto')}
          {money('price', 'Precio de venta')}
          {money('cpa', 'Pauta por pedido (CPA)', 'El que marca tu administrador de anuncios')}
          {money('extra', 'Empaque y regalos', 'Por cada entrega')}
          {money('shipping', 'Flete de envío', 'Por pedido enviado')}
          {money('returnCost', 'Costo por devolución', 'Por pedido devuelto')}
          {money('handling', 'Logístico fijo', 'Por pedido enviado')}
          <div>
            <label className={labelCls} htmlFor="d-orders">
              Pedidos
            </label>
            <NumInput id="d-orders" unit="ped." max={1000000} value={d.orders} onChange={(v) => set('orders', Math.round(v))} />
          </div>
          <div>
            <label className={labelCls} htmlFor="d-cancelled">
              Se cancelan antes de enviar
            </label>
            <NumInput id="d-cancelled" unit="%" max={100} value={d.cancelled} onChange={(v) => set('cancelled', v)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="d-delivered">
              Se entregan, de los enviados
            </label>
            <NumInput id="d-delivered" unit="%" max={100} value={d.delivered} onChange={(v) => set('delivered', v)} />
          </div>
        </div>
        <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2.5 text-[12px] text-slate-600">
          De {n1(d.orders)} pedidos: {n1(r.cancelled)} cancelados, {n1(r.shipped)} enviados, <strong className="text-slate-900">{n1(r.delivered)} entregados</strong> y {n1(r.returned)} devueltos.
        </p>
      </Card>

      <div className="space-y-5">
        <Card title="Resultado" right={lv && <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${LEVEL[lv].cls}`}>{LEVEL[lv].text}</span>}>
          <p className={`text-[30px] leading-tight font-bold tabular-nums ${color(lv)}`}>{ready ? cop(r.margin) : '—'}</p>
          <p className="text-[13px] text-slate-500">{ready ? `Margen neto: ${pctTxt(r.pct, 1)} de lo que recaudas` : 'Escribe el costo, el precio y la pauta.'}</p>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
            {[
              ['Recaudas', ready ? cop(r.income) : '—'],
              ['Costos', cop(r.total)],
              ['Pauta por entrega', cop(r.adsPerDelivery)],
              ['CPA final por entrega', cop(r.finalCpa)],
              ['ROAS', ready ? roasTxt(r.roas) : '—'],
              ['Ganancia por entrega', ready ? cop(r.margin / r.delivered) : '—'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[12px] text-slate-500">{k}</dt>
                <dd className="text-[15px] font-semibold text-slate-900 tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[12px] text-slate-500">El CPA final suma pauta, fletes, devoluciones, logístico y empaque, repartidos entre los pedidos cobrados.</p>
          {alerts.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {alerts.map((a) => (
                <li key={String(a)} className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                  {a}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="¿A qué precio vender?">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="d-target" className="text-[13px] text-slate-700">
              Quiero ganar
            </label>
            <div className="w-24">
              <NumInput id="d-target" unit="%" max={80} value={d.target} onChange={(v) => set('target', v)} />
            </div>
            {[15, 20, 25, 30].map((t) => (
              <button key={t} onClick={() => set('target', t)} aria-pressed={d.target === t} className={`h-9 px-3 rounded-lg text-[12px] font-semibold ${d.target === t ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                {t}%
              </button>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4">
            {(
              [
                ['Para no perder', r.evenPrice],
                [`Para ganar ${n1(d.target)}%`, r.targetPrice],
              ] as const
            ).map(([t, v]) => (
              <div key={t}>
                <p className="text-[12px] text-slate-500">{t}</p>
                <p className="text-[20px] font-bold tabular-nums text-slate-900">{v ? cop(Math.ceil(v)) : '—'}</p>
                {!!v && (
                  <button onClick={() => set('price', Math.ceil(v))} className="mt-1 text-[12px] font-semibold text-brand-blue hover:underline">
                    Usar este precio
                  </button>
                )}
              </div>
            ))}
          </div>
          {r.atTarget && r.total > 0 && (
            <p className="mt-3 text-[12px] text-slate-600">
              A {cop(Math.ceil(r.targetPrice || 0))} ganas {cop(r.atTarget.profitEach)} por entrega. Aguantas una pauta de hasta <strong>{cop(r.atTarget.maxCpa)}</strong> por pedido
              {r.atTarget.minDelivered !== null && (
                <>
                  , o que las entregas bajen hasta <strong>{pctTxt(r.atTarget.minDelivered)}</strong>
                </>
              )}
              , antes de perder.
            </p>
          )}
        </Card>
      </div>

      <Card title="En qué se va la plata">
        <div className="divide-y divide-slate-100">
          {COSTS.map(([k, t]) => (
            <div key={k} className="py-2 grid grid-cols-[minmax(0,1fr)_auto_44px] gap-3 text-[13px] tabular-nums">
              <span className="text-slate-600">{t}</span>
              <span className="font-semibold text-slate-900">{cop(r.costs[k])}</span>
              <span className="text-right text-slate-500">{r.total > 0 ? pctTxt(r.costs[k] / r.total) : '—'}</span>
            </div>
          ))}
          <div className="py-2 grid grid-cols-[minmax(0,1fr)_auto_44px] gap-3 text-[13px] font-bold text-slate-900 tabular-nums">
            <span>Total costos</span>
            <span>{cop(r.total)}</span>
            <span />
          </div>
        </div>
      </Card>

      <Card title="Si las cosas cambian">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              ['price', 'Precio ±', '%'],
              ['costs', 'Costos ±', '%'],
              ['delivered', 'Entrega ±', 'pts'],
              ['cancelled', 'Cancelación ±', 'pts'],
            ] as const
          ).map(([k, t, u]) => (
            <div key={k}>
              <label className={labelCls} htmlFor={`w-${k}`}>
                {t}
              </label>
              <NumInput id={`w-${k}`} unit={u} max={50} value={swing[k]} onChange={(v) => setSwing((w) => ({ ...w, [k]: v }))} />
            </div>
          ))}
        </div>
        <div className="mt-4 divide-y divide-slate-100">
          {(
            [
              ['Pesimista', -1],
              ['Como está', 0],
              ['Optimista', 1],
            ] as const
          ).map(([t, sign]) => {
            const s = scenario(d, swing, sign);
            const x = dropResult(s);
            return (
              <div key={t} className="py-2.5 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-slate-900">{t}</p>
                  <p className="text-[12px] text-slate-500">
                    {cop(s.price)} · {n1(s.delivered)}% entregas · {n1(s.cancelled)}% cancelados
                  </p>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <p className={`text-[14px] font-bold ${ready ? color(level(x.pct ?? (x.margin < 0 ? -1 : null))) : 'text-slate-900'}`}>{ready ? cop(x.margin) : '—'}</p>
                  <p className="text-[12px] text-slate-500">{ready ? pctTxt(x.pct, 1) : ''}</p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
