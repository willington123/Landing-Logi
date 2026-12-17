'use client';

// Integraciones → Pregona, two shortcuts so the team doesn't link products one by one:
// - "Traer de Pregona": pick several products of a store from Pregona's Excel; each becomes a Konnexa product
//   (sold by WhatsApp and in manual orders), already linked. Only the price is asked.
// - "Vincular automáticamente": products that already exist in Konnexa are matched to Pregona's by name.
import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, Loader2, Wand2 } from 'lucide-react';
import { groupByStock } from '@/lib/pregona-catalog';

interface Link {
  storeId: number;
  storeName: string;
  productId: number;
  name: string;
  size?: string | null;
}
interface Catalog {
  stores: { id: number; name: string; client: string; api: boolean }[];
  products: { id: number; storeId: number; name: string; size: string; stockId: string }[];
}
type CatProduct = Catalog['products'][number];
interface KProduct {
  id: string;
  name: string;
  link: Link | null;
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const words = (s: string) => plain(s).split(' ').filter((w) => w.length >= 3);
import { sizeLabel } from '@/lib/pregona-catalog';
const cop = (n: number) => `$${n.toLocaleString('es-CO')}`;

// 3 = same name, 2 = every word of one is in the other. Lower isn't suggested.
function score(a: string, b: string) {
  const pa = plain(a);
  const pb = plain(b);
  if (!pa || !pb) return 0;
  if (pa === pb) return 3;
  const wa = words(a);
  const wb = words(b);
  if (wa.length && wb.length && (wa.every((w) => wb.includes(w)) || wb.every((w) => wa.includes(w)))) return 2;
  return 0;
}

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}

export default function PregonaBulk({ catalog, products, onDone }: { catalog: Catalog; products: KProduct[]; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState<'import' | 'auto' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stores = useMemo(() => new Map(catalog.stores.map((s) => [s.id, s])), [catalog]);
  // Same store + stock = the same item in the warehouse: shown (and brought) once.
  const groups = useMemo(() => groupByStock(catalog.products), [catalog]);
  const apiStores = useMemo(
    () => catalog.stores.filter((s) => s.api && catalog.products.some((p) => p.storeId === s.id)).sort((a, b) => `${a.client} ${a.name}`.localeCompare(`${b.client} ${b.name}`)),
    [catalog],
  );
  const linkedKeys = useMemo(() => {
    const ids = new Set(products.filter((p) => p.link).map((p) => `${p.link!.storeId}:${p.link!.productId}`));
    // A group counts as already in Konnexa when any of its IDs is linked.
    return new Set(groups.filter((g) => g.ids.some((id) => ids.has(`${g.storeId}:${id}`))).map((g) => `${g.storeId}:${g.id}`));
  }, [products, groups]);

  // ---- bring several ----
  const [storeId, setStoreId] = useState<number>(0);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Record<string, string>>({}); // "store:id" → price text
  const [same, setSame] = useState('');
  const list = useMemo(() => {
    const ws = plain(q).split(' ').filter(Boolean);
    return groups.filter((p) => p.storeId === storeId && (!ws.length || ws.every((w) => plain(`${p.name} ${p.aka.join(' ')} ${p.size} ${p.ids.join(' ')}`).includes(w))));
  }, [groups, storeId, q]);
  const key = (p: CatProduct) => `${p.storeId}:${p.id}`;
  const pickedList = Object.keys(picked);
  const price = (t: string) => Number(t.replace(/\D/g, '')) || 0;
  const ready = pickedList.length > 0 && pickedList.every((k) => price(picked[k]) >= 1000);
  const toggle = (p: CatProduct) =>
    setPicked((cur) => {
      const next = { ...cur };
      if (key(p) in next) delete next[key(p)];
      else next[key(p)] = same;
      return next;
    });
  const bring = async () => {
    setBusy(true);
    setError(null);
    try {
      const items = pickedList.map((k) => {
        const [s, id] = k.split(':').map(Number);
        return { storeId: s, productId: id, price: price(picked[k]) };
      });
      const d = await send('/api/integrations/pregona/import', 'POST', { items });
      setPicked({});
      setOpen(null);
      onDone(`Listo: ${d.added} ${d.added === 1 ? 'producto traído' : 'productos traídos'} y vinculados${d.skipped ? ` (${d.skipped} ya estaban)` : ''}. Los ves en Productos.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  // ---- automatic linking ----
  const suggestions = useMemo(
    () =>
      products
        .filter((p) => !p.link)
        .map((p) => {
          const cands = groups
            .filter((c) => stores.get(c.storeId)?.api !== false)
            .map((c) => ({ c, s: Math.max(score(p.name, c.name), ...c.aka.map((a) => score(p.name, a))) }))
            .filter((x) => x.s >= 2)
            .sort((a, b) => b.s - a.s)
            .slice(0, 8)
            .map((x) => x.c);
          return { p, cands };
        })
        .filter((x) => x.cands.length),
    [products, groups, stores],
  );
  const [choice, setChoice] = useState<Record<string, string>>({}); // konnexa id → "store:id" | ''
  const chosen = (id: string, cands: CatProduct[]) => (id in choice ? choice[id] : key(cands[0]));
  const autoLink = async () => {
    setBusy(true);
    setError(null);
    try {
      const links = suggestions
        .map(({ p, cands }) => ({ p, k: chosen(p.id, cands) }))
        .filter((x) => x.k)
        .map(({ p, k }) => {
          const c = groups.find((x) => key(x) === k)!;
          return { productId: p.id, link: { storeId: c.storeId, storeName: stores.get(c.storeId)?.name || '', productId: c.id, name: c.name, size: c.size || null } };
        });
      const d = await send('/api/integrations/pregona', 'PATCH', { links });
      setOpen(null);
      setChoice({});
      onDone(`Listo: ${d.linked} ${d.linked === 1 ? 'producto vinculado' : 'productos vinculados'}.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const autoCount = suggestions.filter(({ p, cands }) => chosen(p.id, cands)).length;
  const optionText = (c: CatProduct) => `${c.name}${sizeLabel(c.size) ? ` · ${sizeLabel(c.size)}` : ''} — ${stores.get(c.storeId)?.name || `tienda ${c.storeId}`} (ID ${c.id})`;

  const tab = (id: 'import' | 'auto', icon: React.ReactNode, label: string) => (
    <button type="button" onClick={() => (setOpen(open === id ? null : id), setError(null))} className={`h-9 px-3 rounded-lg border text-[12.5px] font-semibold inline-flex items-center gap-1.5 ${open === id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-800 hover:bg-slate-50'}`}>
      {icon} {label}
    </button>
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {tab('import', <Download className="w-3.5 h-3.5" />, 'Traer varios de Pregona')}
        {tab('auto', <Wand2 className="w-3.5 h-3.5" />, `Vincular automáticamente${suggestions.length ? ` (${suggestions.length})` : ''}`)}
      </div>

      {open === 'import' && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
          <p className="text-[12.5px] text-slate-600">
            Elige una tienda, marca los productos y ponles el precio de venta de 1 unidad. Se crean en <b>Productos</b> (para WhatsApp y pedidos a mano) ya vinculados con Pregona. Luego puedes agregarles foto y más ofertas.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select value={storeId} onChange={(e) => (setStoreId(Number(e.target.value)), setQ(''))} aria-label="Tienda de Pregona" className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-[13px]">
              <option value={0}>Elige la tienda…</option>
              {apiStores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.client && s.client !== s.name ? ` (${s.client})` : ''}
                </option>
              ))}
            </select>
            <input value={q} onChange={(e) => setQ(e.target.value)} disabled={!storeId} placeholder="Filtrar por nombre o talla" className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] disabled:opacity-50" />
          </div>
          {storeId > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-600">
                <button type="button" onClick={() => setPicked((cur) => ({ ...cur, ...Object.fromEntries(list.filter((p) => !linkedKeys.has(key(p)) && !(key(p) in cur)).map((p) => [key(p), same])) }))} className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white">
                  Marcar todos ({list.filter((p) => !linkedKeys.has(key(p))).length})
                </button>
                <span>Mismo precio para todos:</span>
                <input inputMode="numeric" value={same} onChange={(e) => setSame(e.target.value.replace(/\D/g, ''))} placeholder="Ej. 89900" className="h-8 w-28 rounded-lg border border-slate-200 bg-white px-2 text-[13px]" />
                <button type="button" disabled={!same || !pickedList.length} onClick={() => setPicked((cur) => Object.fromEntries(Object.keys(cur).map((k) => [k, same])))} className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40">
                  Poner a los marcados
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                {!list.length && <p className="p-3 text-[12.5px] text-slate-500">No hay productos con ese filtro.</p>}
                {list.map((p) => {
                  const k = key(p);
                  const done = linkedKeys.has(k);
                  const on = k in picked;
                  return (
                    <div key={k} className="flex items-center gap-2 p-2 text-[12.5px]">
                      <label className="flex flex-1 items-center gap-2 min-w-0 cursor-pointer">
                        <input type="checkbox" checked={on} disabled={done} onChange={() => toggle(p)} className="w-4 h-4 shrink-0" />
                        <span className="min-w-0">
                          <b className="text-slate-900">{p.name}</b>
                          {sizeLabel(p.size) && <span className="text-slate-600"> · {sizeLabel(p.size)}</span>}
                          <span className="block text-slate-500">ID Pregona {p.id}{done ? ' · ya está en Konnexa' : ''}</span>
                          {p.aka.length > 0 && <span className="block text-[11.5px] text-slate-500">Mismo producto: {p.aka.slice(0, 3).join(', ')}{p.aka.length > 3 ? '…' : ''}</span>}
                        </span>
                      </label>
                      {on && (
                        <input inputMode="numeric" value={picked[k]} onChange={(e) => setPicked({ ...picked, [k]: e.target.value.replace(/\D/g, '') })} placeholder="Precio" aria-label={`Precio de ${p.name}`} className={`h-8 w-24 shrink-0 rounded-lg border px-2 text-[13px] ${price(picked[k]) >= 1000 ? 'border-slate-200' : 'border-amber-300 bg-amber-50'}`} />
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={bring} disabled={busy || !ready} className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Traer {pickedList.length || ''} {pickedList.length === 1 ? 'producto' : 'productos'}
            </button>
            {pickedList.length > 0 && !ready && <span className="text-[12px] text-amber-700">Falta el precio (mínimo {cop(1000)}) en algún producto marcado.</span>}
          </div>
        </div>
      )}

      {open === 'auto' && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
          {!suggestions.length ? (
            <p className="text-[12.5px] text-slate-600">No encontramos productos de Konnexa sin vincular con un nombre parecido en el Excel. Usa «Traer varios de Pregona» o vincúlalos a mano.</p>
          ) : (
            <>
              <p className="text-[12.5px] text-slate-600">Encontramos estos productos con nombre parecido. Revisa la talla y la tienda; si alguno no va, elige «No vincular».</p>
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                {suggestions.map(({ p, cands }) => (
                  <div key={p.id} className="p-2 space-y-1">
                    <p className="text-[13px] font-medium text-slate-900">{p.name}</p>
                    <select value={chosen(p.id, cands)} onChange={(e) => setChoice({ ...choice, [p.id]: e.target.value })} aria-label={`Producto de Pregona para ${p.name}`} className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-[12.5px]">
                      {cands.map((c) => (
                        <option key={key(c)} value={key(c)}>
                          {optionText(c)}
                        </option>
                      ))}
                      <option value="">No vincular</option>
                    </select>
                  </div>
                ))}
              </div>
              <button type="button" onClick={autoLink} disabled={busy || !autoCount} className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Vincular {autoCount}
              </button>
            </>
          )}
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
