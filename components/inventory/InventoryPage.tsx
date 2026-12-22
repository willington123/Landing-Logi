'use client';

// /inventario: how many units are left of each product. Numbers: lib/inventory.ts.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { isCloud } from '@/lib/cloud';
import type { MoveKind, SourceOption, StockRow, StockSource } from '@/lib/inventory';

const input = 'w-full h-11 text-sm bg-white border border-slate-300 rounded-xl px-3.5 outline-none focus:border-brand-navy focus:ring-2 focus:ring-brand-navy/10';
const primary = 'h-11 px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50';
const secondary = 'h-11 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 inline-flex items-center justify-center gap-2 hover:border-slate-300 disabled:opacity-50';
const label = 'block text-sm font-semibold text-slate-900 mb-1.5';

const n = (v: number) => v.toLocaleString('es-CO');
const units = (v: number) => `${n(v)} ${Math.abs(v) === 1 ? 'unidad' : 'unidades'}`;
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 7);
const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const MOVE: Record<MoveKind, string> = { in: 'Entraron', out: 'Salieron', count: 'Conteo:' };
const STATE = {
  ok: { text: 'Con existencias', cls: 'bg-emerald-50 text-emerald-800' },
  low: { text: 'Se está acabando', cls: 'bg-amber-100 text-amber-900' },
  out: { text: 'Agotado', cls: 'bg-red-50 text-red-700' },
};

async function api(method = 'GET', body?: unknown, query = '') {
  const res = await fetch(`/api/inventory${query}`, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || 'No se pudo completar. Inténtalo de nuevo.');
  return d;
}

function Dialog({ title, busy, onClose, children }: { title: string; busy: boolean; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = busy ? () => {} : onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="!mt-0 fixed inset-0 z-[80] bg-slate-900/50 flex items-end sm:items-center justify-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92dvh] flex flex-col outline-none">
        <div className="flex items-center gap-2 px-5 h-14 border-b border-slate-100 shrink-0">
          <h2 className="text-base font-semibold text-slate-900 flex-1 truncate">{title}</h2>
          <button type="button" aria-label="Cerrar" onClick={onClose} disabled={busy} className="w-9 h-9 -mr-2 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Footer({ busy, onClose, text }: { busy: boolean; onClose: () => void; text: string }) {
  return (
    <div className="flex gap-2 justify-end px-5 py-3 border-t border-slate-100 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <button type="button" onClick={onClose} disabled={busy} className={secondary}>
        Cancelar
      </button>
      <button type="submit" disabled={busy} className={primary}>
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} {text}
      </button>
    </div>
  );
}
const Problem = ({ text }: { text: string }) => (
  <p role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-[13px] text-red-700">
    {text}
  </p>
);

const KIND = { landing: 'Landing', product: 'Producto de WhatsApp', shopify: 'Shopify' };

function ItemForm({ item, rows, onClose, onSaved }: { item?: StockRow; rows: StockRow[]; onClose: () => void; onSaved: (rows: StockRow[]) => void }) {
  const [options, setOptions] = useState<SourceOption[] | null>(null);
  const [sources, setSources] = useState<StockSource[]>(item?.sources || []);
  const [name, setName] = useState(item?.name || '');
  const [count, setCount] = useState('');
  const [min, setMin] = useState(String(item?.min ?? 10));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api('GET', undefined, '?sources=1')
      .then((d) => {
        // One that no longer exists (deleted landing) stays visible, so it can be unticked.
        const gone = (item?.sources || []).filter((s) => !d.sources.some((o: SourceOption) => o.key === s.key));
        setOptions([...d.sources, ...gone.map((s) => ({ key: s.key, name: s.key.startsWith('s:') ? s.key.slice(2) : 'Producto eliminado', kind: s.key.startsWith('s:') ? 'shopify' : s.key.startsWith('prd-') ? 'product' : 'landing', group: s.key }))]);
      })
      .catch((e) => {
        setOptions([]);
        setError(e.message);
      });
  }, [item]);

  const usedBy = (key: string) => rows.find((r) => r.id !== item?.id && r.sources.some((s) => s.key === key))?.name;
  const toggle = (o: SourceOption) => {
    if (sources.some((s) => s.key === o.key)) return setSources(sources.filter((s) => s.key !== o.key));
    // Products marked as "mismo producto que…" come together.
    const same = (options || []).filter((x) => x.key === o.key || (x.group === o.group && !sources.some((s) => s.key === x.key) && !usedBy(x.key)));
    setSources([...sources, ...same.map((x) => ({ key: x.key, per: 1 }))]);
    if (!name.trim()) setName(o.name.slice(0, 80));
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const d = await api('PUT', { id: item?.id, name, sources, min, ...(item ? {} : { count }) });
      onSaved(d.items);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };
  const words = q.trim().toLowerCase();
  const shown = (options || []).filter((o) => o.name.toLowerCase().includes(words));
  return (
    <Dialog title={item ? 'Editar producto' : 'Agregar producto'} busy={busy} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col min-h-0">
        <div className="p-5 space-y-5 overflow-y-auto">
          <fieldset>
            <legend className={label}>¿Qué ventas descuentan de aquí?</legend>
            <p className="text-[13px] text-slate-600 mb-2">Marca todas las que despachan la misma mercancía. Pueden ser varias.</p>
            {(options?.length || 0) > 6 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" aria-label="Buscar producto" className={`${input} mb-2`} />}
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {!options && <p className="p-4 text-[13px] text-slate-600">Cargando…</p>}
              {options && !shown.length && <p className="p-4 text-[13px] text-slate-600">{options.length ? 'No hay ninguno con ese nombre.' : 'Todavía no tienes landings ni productos.'}</p>}
              {shown.map((o) => {
                const s = sources.find((x) => x.key === o.key);
                const other = usedBy(o.key);
                return (
                  <div key={o.key} className="px-3.5 py-2.5">
                    <label className={`flex items-start gap-3 ${other ? 'opacity-60' : 'cursor-pointer'}`}>
                      <input type="checkbox" checked={Boolean(s)} disabled={Boolean(other)} onChange={() => toggle(o)} className="mt-0.5 w-5 h-5 shrink-0 accent-slate-900" />
                      <span className="min-w-0">
                        <span className="block text-sm text-slate-900 break-words">{o.name}</span>
                        <span className="block text-[12px] text-slate-500">{other ? `Ya descuenta de «${other}»` : KIND[o.kind]}</span>
                      </span>
                    </label>
                    {s && o.kind === 'shopify' && (
                      <label className="mt-2 ml-8 flex items-center gap-2 text-[13px] text-slate-700">
                        Cada venta lleva
                        <input value={s.per || ''} inputMode="numeric" onChange={(e) => setSources(sources.map((x) => (x.key === o.key ? { ...x, per: Number(digits(e.target.value).slice(0, 3)) } : x)))} className="w-14 h-9 rounded-lg border border-slate-300 text-center" aria-label={`Unidades por venta de ${o.name}`} />
                        {s.per === 1 ? 'unidad' : 'unidades'}
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
          <label className="block">
            <span className={label}>Nombre</span>
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ej. Corrector de postura" className={input} />
          </label>
          {!item && (
            <label className="block">
              <span className={label}>¿Cuántas unidades tienes para vender?</span>
              <input value={count} inputMode="numeric" onChange={(e) => setCount(digits(e.target.value))} placeholder="Ej. 120" className={input} />
              <span className="block mt-1.5 text-[13px] text-slate-600">No cuentes las de pedidos ya confirmados que faltan por despachar.</span>
            </label>
          )}
          <label className="block">
            <span className={label}>Avísame cuando queden</span>
            <span className="flex items-center gap-2 text-sm text-slate-700">
              <input value={min} inputMode="numeric" onChange={(e) => setMin(digits(e.target.value))} className={`${input} !w-28`} /> unidades o menos
            </span>
          </label>
          {error && <Problem text={error} />}
        </div>
        <Footer busy={busy} onClose={onClose} text={item ? 'Guardar' : 'Agregar'} />
      </form>
    </Dialog>
  );
}

const ACTIONS: { id: MoveKind; text: string; ask: string; help: string }[] = [
  { id: 'in', text: 'Entraron', ask: '¿Cuántas unidades llegaron?', help: 'Se suman a las que tienes.' },
  { id: 'out', text: 'Salieron', ask: '¿Cuántas unidades salieron?', help: 'Dañadas, regaladas o vendidas por fuera de Konnexa.' },
  { id: 'count', text: 'Contar de nuevo', ask: '¿Cuántas hay para vender ahora?', help: 'Reemplaza la cifra actual. No cuentes las de pedidos ya confirmados que faltan por despachar.' },
];

function MoveForm({ item, onClose, onSaved }: { item: StockRow; onClose: () => void; onSaved: (rows: StockRow[]) => void }) {
  const [kind, setKind] = useState<MoveKind>('in');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const a = ACTIONS.find((x) => x.id === kind)!;
  const after = qty === '' ? null : kind === 'count' ? Number(qty) : item.available + (kind === 'in' ? 1 : -1) * Number(qty);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved((await api('POST', { id: item.id, kind, qty, note })).items);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={item.name} busy={busy} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col min-h-0">
        <div className="p-5 space-y-5 overflow-y-auto">
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Qué pasó">
            {ACTIONS.map((x) => (
              <button key={x.id} type="button" aria-pressed={kind === x.id} onClick={() => setKind(x.id)} className={`min-h-11 px-2 py-1.5 rounded-xl text-[13px] font-semibold border ${kind === x.id ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-700'}`}>
                {x.text}
              </button>
            ))}
          </div>
          <label className="block">
            <span className={label}>{a.ask}</span>
            <input value={qty} inputMode="numeric" onChange={(e) => setQty(digits(e.target.value))} className={input} />
            <span className="block mt-1.5 text-[13px] text-slate-600">{a.help}</span>
          </label>
          <label className="block">
            <span className={label}>Nota (opcional)</span>
            <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder="Ej. Pedido al proveedor" className={input} />
          </label>
          {after !== null && (
            <p className="text-sm text-slate-700">
              Había {n(item.available)} y {after === 1 ? 'quedará' : 'quedarán'} <b className="text-slate-900">{units(after)}</b>.
            </p>
          )}
          {error && <Problem text={error} />}
        </div>
        <Footer busy={busy} onClose={onClose} text="Guardar" />
      </form>
    </Dialog>
  );
}

export default function InventoryPage() {
  const [cloud, setCloud] = useState<boolean | null>(null);
  const [rows, setRows] = useState<StockRow[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [form, setForm] = useState<{ item?: StockRow } | null>(null);
  const [move, setMove] = useState<StockRow | null>(null);

  const load = useCallback(() => {
    setError('');
    api()
      .then((d) => {
        setRows(d.items);
        setCanManage(d.canManage);
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    isCloud().then((c) => {
      setCloud(c);
      if (c) load();
    });
  }, [load]);

  const saved = (text: string) => (items: StockRow[]) => {
    setRows(items);
    setForm(null);
    setMove(null);
    setError('');
    setDone(text);
  };
  const remove = async (r: StockRow) => {
    if (!window.confirm(`¿Quitar «${r.name}» del inventario? Se borra su cuenta y su historial. Tus pedidos y landings no cambian.`)) return;
    try {
      saved('Producto quitado del inventario.')((await api('DELETE', undefined, `?id=${encodeURIComponent(r.id)}`)).items);
    } catch (e: any) {
      setDone('');
      setError(e.message);
    }
  };

  if (cloud === false) return <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">El inventario necesita la base de datos de Konnexa conectada.</p>;
  const order = { out: 0, low: 1, ok: 2 };
  const list = [...(rows || [])].sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name, 'es'));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 max-w-xl">Cuántas unidades te quedan para vender. Se descuentan solas cuando un pedido se confirma.</p>
        {canManage && list.length > 0 && (
          <button onClick={() => setForm({})} className={primary}>
            <Plus className="w-4 h-4" /> Agregar producto
          </button>
        )}
      </div>
      {error && (
        <div className="space-y-2">
          <Problem text={error} />
          {!rows && (
            <button onClick={load} className={secondary}>
              Intentar de nuevo
            </button>
          )}
        </div>
      )}
      <p role="status" className={done ? 'rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-[13px] text-emerald-800' : 'sr-only'}>
        {done}
      </p>
      {!rows && !error && <div className="h-48 rounded-2xl bg-white border border-slate-200 animate-pulse" />}

      {rows && !rows.length && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <p className="text-base font-semibold text-slate-900">Todavía no llevas inventario</p>
          <p className="text-sm text-slate-600 max-w-md mx-auto">Agrega un producto y di cuántas unidades tienes. Konnexa resta las ventas y te avisa cuando se esté acabando.</p>
          {canManage ? (
            <button onClick={() => setForm({})} className={primary}>
              <Plus className="w-4 h-4" /> Agregar producto
            </button>
          ) : (
            <p className="text-[13px] text-slate-600">Solo el dueño o un administrador pueden agregar productos.</p>
          )}
        </div>
      )}

      {list.length > 0 && (
        <ul className="space-y-3">
          {list.map((r) => (
            <li key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-[15px] font-semibold text-slate-900 break-words">{r.name}</p>
                  <span className={`inline-block mt-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${STATE[r.state].cls}`}>{STATE[r.state].text}</span>
                </div>
                <div className="text-right sm:w-32">
                  <p className={`text-2xl font-semibold tabular-nums ${r.available <= 0 ? 'text-red-700' : 'text-slate-900'}`}>{n(Math.max(0, r.available))}</p>
                  <p className="text-[12px] text-slate-600">{r.available < 0 ? `Vendiste ${n(-r.available)} de más` : 'para vender'}</p>
                </div>
                <div className="w-full sm:w-44 text-[13px] text-slate-600 flex sm:block justify-between gap-3">
                  <p>{r.sold ? `${n(r.sold)} vendidas en 14 días` : 'Sin ventas en 14 días'}</p>
                  {r.daysLeft !== null && <p>{r.daysLeft < 1 ? 'Alcanza para menos de 1 día' : `Alcanza para ${r.daysLeft === 1 ? '1 día' : `unos ${n(r.daysLeft)} días`}`}</p>}
                </div>
                {canManage && (
                  <div className="flex gap-2 w-full sm:w-auto">
                    <button onClick={() => setMove(r)} className={`${secondary} flex-1 sm:flex-none`}>
                      Actualizar
                    </button>
                    <button onClick={() => setForm({ item: r })} className={`${secondary} !px-0 w-11`} aria-label={`Editar ${r.name}`}>
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button onClick={() => remove(r)} className={`${secondary} !px-0 w-11`} aria-label={`Quitar ${r.name}`}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
              <details className="group mt-3 border-t border-slate-100 pt-3">
                <summary className="cursor-pointer list-none inline-flex items-center gap-1 text-[13px] font-semibold text-slate-700">
                  Movimientos <ChevronDown className="w-4 h-4 transition group-open:rotate-180" />
                </summary>
                <ul className="mt-2 space-y-1.5 text-[13px] text-slate-700">
                  {r.moves.map((m) => (
                    <li key={m.at} className="flex flex-wrap gap-x-2">
                      <span className="text-slate-500">{when(m.at)}</span>
                      <span>
                        {MOVE[m.kind]} {units(m.qty)}
                        {m.by ? ` · ${m.by}` : ''}
                        {m.note ? ` · ${m.note}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[12px] text-slate-500">Las ventas se restan solas y no salen en esta lista. Avisa con {units(r.min)} o menos.</p>
              </details>
            </li>
          ))}
        </ul>
      )}

      {list.length > 0 && (
        <details className="group rounded-2xl border border-slate-200 bg-white">
          <summary className="flex items-center justify-between cursor-pointer list-none px-4 py-3 text-[13px] font-semibold text-slate-800">
            ¿Cómo se cuenta? <ChevronDown className="w-4 h-4 transition group-open:rotate-180" />
          </summary>
          <ul className="pl-8 pr-4 pb-4 space-y-2 text-[13px] text-slate-600 list-disc">
            <li>Un pedido descuenta sus unidades cuando queda <b>Confirmado</b>. Los pendientes no descuentan.</li>
            <li>Si se cancela, sale duplicado, fuera de cobertura o <b>Devuelto</b>, sus unidades vuelven. Si una devolución llegó dañada, réstala en Actualizar → Salieron.</li>
            <li>Al llegar a cero, los pedidos siguen entrando y el asistente sigue vendiendo: tú decides si pausas la venta.</li>
            <li>Lo que vendas por fuera de Konnexa anótalo en Actualizar → Salieron.</li>
            <li>Si eliminas un pedido confirmado, sus unidades vuelven a contar como disponibles.</li>
          </ul>
        </details>
      )}

      {form && <ItemForm item={form.item} rows={rows || []} onClose={() => setForm(null)} onSaved={saved(form.item ? 'Cambios guardados.' : 'Producto agregado.')} />}
      {move && <MoveForm item={move} onClose={() => setMove(null)} onSaved={saved('Inventario actualizado.')} />}
    </div>
  );
}
