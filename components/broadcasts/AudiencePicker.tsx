'use client';

// Where the customers of a send come from: orders or chats of Konnexa, a file, or a pasted list.
import React, { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Loader2, Search, MessageCircle, Package, ClipboardList, Upload } from 'lucide-react';
import { BOUGHT, MAX_ROWS, ORDER_GROUPS, importCsv, parseList, type BroadcastRow } from '@/lib/broadcast';
import { orderStatusName } from '@/lib/order-status';
import { call, chip, input, plural, primary, secondary } from './shared';

export type Source = 'orders' | 'chats' | 'file' | 'paste';
type Give = (list: { columns: string[]; rows: BroadcastRow[] }, note: string, source: Source) => void;

const day = (back = 0) => new Date(Date.now() - 5 * 3600_000 - back * 86_400_000).toISOString().slice(0, 10); // Colombia
const PERIODS: [string, number][] = [['7 días', 6], ['30 días', 29], ['90 días', 89], ['1 año', 364]];
const SOURCES: [Source, string, typeof Package][] = [
  ['orders', 'Pedidos', Package],
  ['chats', 'Chats', MessageCircle],
  ['file', 'Archivo', FileSpreadsheet],
  ['paste', 'Pegar lista', ClipboardList],
];
const cut = (found: number) => (found > MAX_ROWS ? ` · se toman los ${MAX_ROWS.toLocaleString('es-CO')} más recientes de ${found.toLocaleString('es-CO')}` : '');

export default function AudiencePicker({ onList }: { onList: Give }) {
  const [source, setSource] = useState<Source>('orders');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="De dónde salen los clientes">
        {SOURCES.map(([id, label, Icon]) => (
          <button key={id} type="button" aria-pressed={source === id} onClick={() => setSource(id)} className={chip(source === id)}>
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>
      {source === 'orders' && <Orders onList={onList} />}
      {source === 'chats' && <Chats onList={onList} />}
      {source === 'file' && <FileList onList={onList} />}
      {source === 'paste' && <Paste onList={onList} />}
    </div>
  );
}

interface Facet {
  id: string;
  count: number;
}
interface Found {
  columns: string[];
  rows: BroadcastRow[];
  found: number;
  noPhone: number;
  groups: Facet[];
  statuses: Facet[];
  products: Facet[];
}
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

function Orders({ onList }: { onList: Give }) {
  const [from, setFrom] = useState(day(89));
  const [to, setTo] = useState(day());
  const [statuses, setStatuses] = useState<string[]>(ORDER_GROUPS[0].statuses);
  const [byState, setByState] = useState(false);
  const [products, setProducts] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [skipBought, setSkipBought] = useState(true);
  const [notBought, setNotBought] = useState('');
  const [city, setCity] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);

  useEffect(() => {
    const n = ++asked.current;
    setBusy(true);
    const wait = setTimeout(async () => {
      try {
        const d = await call<Found>('/api/broadcasts/audience', { source: 'orders', from, to, statuses, products, city, skipBought, notBought });
        if (n !== asked.current) return;
        setFound(d);
        setError(null);
      } catch (e: any) {
        if (n === asked.current) setError(e.message);
      } finally {
        if (n === asked.current) setBusy(false);
      }
    }, 400);
    return () => clearTimeout(wait);
  }, [from, to, statuses, products, city, skipBought, notBought]);

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const chosen = ORDER_GROUPS.find((g) => same(g.statuses, statuses));
  const label = chosen ? chosen.label.toLowerCase() : statuses.map((x) => orderStatusName(x).toLowerCase()).join(', ');
  const onlyBuyers = statuses.length > 0 && statuses.every((x) => BOUGHT.includes(x));
  const q = search.trim().toLowerCase();
  const list = (found?.products || []).filter((p) => products.includes(p.id) || !q || p.id.toLowerCase().includes(q));
  const title = 'text-[13px] font-medium text-slate-900 mb-1.5';
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-5">
      <div>
        <p className={title}>¿A quiénes les escribes?</p>
        <div className="flex flex-wrap gap-1.5">
          {ORDER_GROUPS.map((g) => (
            <button key={g.id} type="button" aria-pressed={chosen?.id === g.id} onClick={() => setStatuses(g.statuses)} className={chip(chosen?.id === g.id)}>
              {g.label} {found && <span className="opacity-70">{(found.groups.find((x) => x.id === g.id)?.count || 0).toLocaleString('es-CO')}</span>}
            </button>
          ))}
        </div>
        <button type="button" aria-expanded={byState} onClick={() => setByState((v) => !v)} className="mt-2 text-[12.5px] text-slate-600 underline underline-offset-2 hover:text-slate-900">
          {byState ? 'Ocultar los estados' : 'Elegir por estado del pedido'}
        </button>
        {byState && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(found?.statuses || []).map((x) => (
              <button key={x.id} type="button" aria-pressed={statuses.includes(x.id)} onClick={() => setStatuses((l) => toggle(l, x.id))} className={chip(statuses.includes(x.id))}>
                {orderStatusName(x.id)} <span className="opacity-70">{x.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div>
        <p className={title}>¿De qué productos?</p>
        {(found?.products.length || 0) > 8 && (
          <label className="relative block max-w-xs mb-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar producto" aria-label="Buscar producto" className="w-full h-9 rounded-lg border border-slate-200 pl-9 pr-3 text-[13px]" />
          </label>
        )}
        <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
          <button type="button" aria-pressed={!products.length} onClick={() => setProducts([])} className={chip(!products.length)}>
            Todos los productos
          </button>
          {list.map((p) => (
            <button key={p.id} type="button" aria-pressed={products.includes(p.id)} onClick={() => setProducts((l) => toggle(l, p.id))} className={chip(products.includes(p.id))}>
              <span className="truncate max-w-[220px]">{p.id}</span> <span className="opacity-70">{p.count}</span>
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[12px] text-slate-500">Puedes marcar varios. El número es cuántos clientes hay.</p>
      </div>

      <div>
        <p className={title}>¿De qué fechas?</p>
        <div className="flex flex-wrap items-end gap-2">
          {PERIODS.map(([name, back]) => (
            <button key={name} type="button" aria-pressed={from === day(back) && to === day()} onClick={() => (setFrom(day(back)), setTo(day()))} className={chip(from === day(back) && to === day())}>
              {name}
            </button>
          ))}
          <label className="text-[12px] text-slate-600">
            Desde
            <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="block h-9 rounded-lg border border-slate-200 px-2 text-[13px] text-slate-800" />
          </label>
          <label className="text-[12px] text-slate-600">
            Hasta
            <input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className="block h-9 rounded-lg border border-slate-200 px-2 text-[13px] text-slate-800" />
          </label>
        </div>
      </div>

      <div className="space-y-3">
        <p className={`${title} mb-0`}>Afinar (opcional)</p>
        {!onlyBuyers && (
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={skipBought} onChange={(e) => setSkipBought(e.target.checked)} className="w-4 h-4 mt-0.5 shrink-0" />
            <span>Quitar a quienes después sí hicieron un pedido confirmado</span>
          </label>
        )}
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block text-[12px] text-slate-600">
            Quitar a quienes ya compraron
            <select value={notBought} onChange={(e) => setNotBought(e.target.value)} className={input}>
              <option value="">Ninguno</option>
              {Array.from(new Set([...(notBought ? [notBought] : []), ...(found?.products || []).map((p) => p.id)])).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] text-slate-600">
            Ciudad
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ej.: Cali" className={input} />
          </label>
        </div>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      <Use
        busy={busy}
        n={found?.rows.length ?? null}
        note={found ? `${found.noPhone ? ` · ${plural(found.noPhone, 'pedido', 'pedidos')} sin celular válido` : ''}${cut(found.found)}` : ''}
        onUse={() => found && onList(found, `${plural(found.rows.length, 'cliente', 'clientes')} · ${label}${products.length ? ` · ${products.join(', ')}` : ''}${cut(found.found)}. Si alguien tiene varios pedidos, se usa el más reciente`, 'orders')}
      />
    </div>
  );
}

function Chats({ onList }: { onList: Give }) {
  const [days, setDays] = useState(30);
  const [tags, setTags] = useState<string[]>([]);
  const [noOrder, setNoOrder] = useState(true);
  const [all, setAll] = useState<{ id: string; name: string }[]>([]);
  const [found, setFound] = useState<{ columns: string[]; rows: BroadcastRow[]; found: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);
  useEffect(() => {
    const n = ++asked.current;
    setBusy(true);
    call('/api/broadcasts/audience', { source: 'chats', days, tags, noOrder })
      .then(
        (d) => n === asked.current && (setAll(d.tags), setFound(d), setError(null)),
        (e) => n === asked.current && (setError(e.message), setFound(null)),
      )
      .finally(() => n === asked.current && setBusy(false));
  }, [days, tags, noOrder]);
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-4">
      <div>
        <p className="text-[12px] text-slate-600 mb-1.5">Te escribieron en los últimos</p>
        <div className="flex flex-wrap gap-1.5">
          {[7, 30, 90, 180].map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={chip(days === d)}>
              {d} días
            </button>
          ))}
        </div>
      </div>
      {all.length > 0 && (
        <div>
          <p className="text-[12px] text-slate-600 mb-1.5">Con alguna de estas etiquetas (ninguna marcada = todos)</p>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
            {all.map((t) => (
              <button key={t.id} type="button" aria-pressed={tags.includes(t.id)} onClick={() => setTags((l) => (l.includes(t.id) ? l.filter((x) => x !== t.id) : [...l, t.id]))} className={chip(tags.includes(t.id))}>
                {t.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={noOrder} onChange={(e) => setNoOrder(e.target.checked)} className="w-4 h-4" /> Solo quienes preguntaron y no compraron (últimos 6 meses)
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Use busy={busy} n={found?.rows.length ?? null} note={found ? cut(found.found) : ''} onUse={() => found && onList(found, `${plural(found.rows.length, 'cliente', 'clientes')} de tus chats${cut(found.found)}`, 'chats')} />
    </div>
  );
}

function Use({ busy, n, note, onUse }: { busy: boolean; n: number | null; note: string; onUse: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={onUse} disabled={busy || !n} className={primary}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {n === null || busy ? 'Buscando…' : n ? `Usar estos ${plural(n, 'cliente', 'clientes')}` : 'Nadie cumple esos filtros'}
      </button>
      {!busy && note && <span className="text-[12px] text-slate-500">{note.replace(/^ · /, '')}</span>}
    </div>
  );
}

function FileList({ onList }: { onList: Give }) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const onFile = async (f?: File) => {
    if (!f) return;
    setError(null);
    if (ref.current) ref.current.value = '';
    if (/\.xlsx?$/i.test(f.name)) return setError('Ese es un archivo de Excel. Ábrelo y usa Archivo → Guardar como → CSV, o copia las celdas y pégalas en «Pegar lista».');
    const r = importCsv(await f.text());
    if (!r.rows.length) return setError('No encontré clientes con celular en ese archivo.');
    const gone = r.removed;
    onList(
      r,
      [
        `${plural(r.rows.length, 'cliente', 'clientes')}${r.kind === 'shopify' ? ' del archivo de Shopify' : ' del archivo'}`,
        gone.tests && `${gone.tests} de prueba quitados`,
        gone.duplicates && `${gone.duplicates} repetidos quitados`,
        gone.done && `${gone.done} ya comprados quitados`,
        gone.noPhone && `${gone.noPhone} sin celular`,
      ]
        .filter(Boolean)
        .join(' · '),
      'file',
    );
  };
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
      <button type="button" onClick={() => ref.current?.click()} className={secondary}>
        <Upload className="w-4 h-4" /> Subir archivo (.csv)
      </button>
      <input ref={ref} type="file" accept=".csv,text/csv,.xlsx,.xls" aria-label="Archivo de clientes" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <p className="text-[12px] text-slate-500">
        Sirve el archivo que descargas de Shopify (Pedidos, Pedidos preliminares o Pedidos abandonados → Exportar): cada cliente queda con su producto, unidades, total y ciudad. También un Excel guardado como CSV con celular,
        nombre y otras columnas.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

function Paste({ onList }: { onList: Give }) {
  const [text, setText] = useState('');
  const p = parseList(text);
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
      <textarea
        aria-label="Lista de clientes"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        placeholder={'celular;nombre;producto;total;ciudad\n3001234567;Laura Gómez;Bálsamo Rosa (1 unidad);$79.900;Cali'}
        className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] font-mono focus:outline-none focus:ring-2 focus:ring-slate-900/10"
      />
      <button
        type="button"
        disabled={!p.rows.length}
        onClick={() => onList(p, [plural(p.rows.length, 'cliente', 'clientes'), p.invalid && `${p.invalid} sin celular válido`, p.duplicates && `${p.duplicates} repetidos quitados`].filter(Boolean).join(' · '), 'paste')}
        className={primary}
      >
        {p.rows.length ? `Usar estos ${plural(p.rows.length, 'cliente', 'clientes')}` : 'Pega aquí las filas de Excel o Google Sheets'}
      </button>
    </div>
  );
}
