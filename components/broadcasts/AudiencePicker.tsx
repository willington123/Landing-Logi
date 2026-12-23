'use client';

// Where the customers of a send come from: orders or chats of Konnexa, a file, or a pasted list.
import React, { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Loader2, MessageCircle, Package, ClipboardList, Upload } from 'lucide-react';
import { MAX_ROWS, importCsv, parseList, type BroadcastRow } from '@/lib/broadcast';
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
function Orders({ onList }: { onList: Give }) {
  const [from, setFrom] = useState(day(29));
  const [to, setTo] = useState(day());
  const [statuses, setStatuses] = useState<string[]>([]);
  const [products, setProducts] = useState<string[]>([]);
  const [city, setCity] = useState('');
  const [facets, setFacets] = useState<{ statuses: Facet[]; products: Facet[] } | null>(null);
  const [found, setFound] = useState<{ columns: string[]; rows: BroadcastRow[]; found: number; noPhone: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);

  useEffect(() => {
    const n = ++asked.current;
    setBusy(true);
    const wait = setTimeout(async () => {
      try {
        const d = await call('/api/broadcasts/audience', { source: 'orders', from, to, statuses, products, city });
        if (n !== asked.current) return;
        setFacets({ statuses: d.statuses, products: d.products });
        setFound(d);
        setError(null);
      } catch (e: any) {
        if (n === asked.current) (setError(e.message), setFound(null));
      } finally {
        if (n === asked.current) setBusy(false);
      }
    }, 400);
    return () => clearTimeout(wait);
  }, [from, to, statuses, products, city]);

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        {PERIODS.map(([label, back]) => (
          <button key={label} type="button" aria-pressed={from === day(back) && to === day()} onClick={() => (setFrom(day(back)), setTo(day()))} className={chip(from === day(back) && to === day())}>
            {label}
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
      {facets && facets.statuses.length > 0 && (
        <div>
          <p className="text-[12px] text-slate-600 mb-1.5">Estado del pedido (ninguno marcado = todos)</p>
          <div className="flex flex-wrap gap-1.5">
            {facets.statuses.map((s) => (
              <button key={s.id} type="button" aria-pressed={statuses.includes(s.id)} onClick={() => setStatuses((l) => toggle(l, s.id))} className={chip(statuses.includes(s.id))}>
                {orderStatusName(s.id)} <span className="opacity-70">{s.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {facets && facets.products.length > 1 && (
        <div>
          <p className="text-[12px] text-slate-600 mb-1.5">Producto (ninguno marcado = todos)</p>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
            {facets.products.map((s) => (
              <button key={s.id} type="button" aria-pressed={products.includes(s.id)} onClick={() => setProducts((l) => toggle(l, s.id))} className={chip(products.includes(s.id))}>
                <span className="truncate max-w-[200px]">{s.id}</span> <span className="opacity-70">{s.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="block text-[12px] text-slate-600 max-w-xs">
        Ciudad (opcional)
        <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ej.: Cali" className={input} />
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Use
        busy={busy}
        n={found?.rows.length ?? null}
        note={found ? `${found.noPhone ? ` · ${found.noPhone} pedidos sin celular válido` : ''}${cut(found.found)}` : ''}
        onUse={() => found && onList(found, `${plural(found.rows.length, 'cliente', 'clientes')} de tus pedidos${cut(found.found)}. Si alguien tiene varios pedidos, se usa el más reciente`, 'orders')}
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
