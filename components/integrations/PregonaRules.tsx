'use client';

// Integraciones → Pregona → "Reglas por nombre": orders that don't come from a linked landing or product (Shopify
// orders, "Horse Boost 1 / 2 / 3"…) are recognised by a word in the product's name and sent as one Pregona product.
import React, { useMemo, useState } from 'react';
import { ArrowRight, Loader2, Plus, X } from 'lucide-react';
import { groupByStock, plainText, sizeLabel, type PregonaCatProduct } from '@/lib/pregona-catalog';

interface Link {
  storeId: number;
  storeName: string;
  productId: number;
  name: string;
  size?: string | null;
}
type Rule = { match: string; link: Link };
interface Props {
  rules: Rule[];
  unmatched: string[];
  catalog: { stores: { id: number; name: string; client: string; api: boolean }[]; products: PregonaCatProduct[] } | null;
  canManage: boolean;
  onSaved: (msg: string) => void;
}

// "Horse Boost 2 unidades" → "horse boost": the words that name the product, without counts and sizes.
const baseName = (s: string) =>
  plainText(s.split(/\s[-–+]\s|\s\+\s|,/)[0])
    .replace(/\b(x?\d+|unidad(es)?|und|uds?|pack|combo|kit|oferta|promo)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export default function PregonaRules({ rules, unmatched, catalog, canManage, onSaved }: Props) {
  const [match, setMatch] = useState('');
  const [q, setQ] = useState('');
  const [manual, setManual] = useState({ storeId: '', productId: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stores = useMemo(() => new Map((catalog?.stores || []).map((s) => [s.id, s])), [catalog]);
  const groups = useMemo(() => groupByStock((catalog?.products || []).filter((p) => stores.get(p.storeId)?.api !== false)), [catalog, stores]);
  const results = useMemo(() => {
    const ws = plainText(q || match).split(' ').filter(Boolean);
    if (!ws.length) return [];
    return groups.filter((g) => ws.every((w) => plainText(`${g.name} ${g.aka.join(' ')} ${g.size} ${g.ids.join(' ')} ${stores.get(g.storeId)?.name || ''}`).includes(w))).slice(0, 25);
  }, [groups, q, match, stores]);
  const ideas = useMemo(() => Array.from(new Set(unmatched.map(baseName).filter((x) => x.length >= 3 && !rules.some((r) => plainText(r.match) === x)))).slice(0, 10), [unmatched, rules]);

  const save = async (next: Rule[], msg: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/integrations/pregona', { method: 'PUT', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: next }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      setMatch('');
      setQ('');
      setManual({ storeId: '', productId: '' });
      onSaved(msg);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const add = (link: Link) => {
    const m = match.replace(/\s+/g, ' ').trim();
    if (m.length < 2) return setError('Escribe primero la palabra que trae el pedido (ej. horse boost).');
    save([...rules.filter((r) => plainText(r.match) !== plainText(m)), { match: m, link }], `Listo: los pedidos con «${m}» se envían como ${link.name || `ID ${link.productId}`}.`);
  };

  return (
    <div className="space-y-2">
      <p className="text-[13px] font-semibold text-slate-900">Reglas por nombre (pedidos de Shopify y nombres repetidos)</p>
      <p className="text-[12px] text-slate-500">
        Si el producto del pedido <b>contiene</b> estas palabras, se envía como el producto de Pregona que elijas. Así «Horse Boost 1», «Horse Boost 2» o «Horse Boost - Pack x3» salen como uno solo. Las unidades del pedido pasan como cantidad.
      </p>

      {rules.length > 0 && (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {rules.map((r) => (
            <div key={r.match} className="flex flex-wrap items-center gap-2 p-2.5 text-[12.5px]">
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-900">«{r.match}»</span>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              <span className="flex-1 min-w-[140px] text-emerald-700">
                {r.link.name || `Producto ${r.link.productId}`}
                {sizeLabel(r.link.size || '') ? ` · ${sizeLabel(r.link.size || '')}` : ''} · {r.link.storeName || `tienda ${r.link.storeId}`}
              </span>
              {canManage && (
                <button type="button" aria-label={`Quitar regla ${r.match}`} disabled={busy} onClick={() => save(rules.filter((x) => x !== r), `Quitamos la regla «${r.match}».`)} className="h-7 w-7 rounded-lg text-slate-400 hover:text-red-600 inline-flex items-center justify-center">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {canManage && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
          {ideas.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-600">
              <span>Pedidos recientes que Pregona no reconoce:</span>
              {ideas.map((i) => (
                <button key={i} type="button" onClick={() => (setMatch(i), setQ(''))} className={`rounded-full border px-2 py-0.5 ${plainText(match) === i ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white hover:border-slate-500'}`}>
                  {i}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-[12px] text-slate-700">
              Si el producto del pedido dice
              <input value={match} onChange={(e) => setMatch(e.target.value.slice(0, 80))} placeholder="Ej. horse boost" className="mt-0.5 block w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" />
            </label>
            {catalog && (
              <label className="text-[12px] text-slate-700">
                Enviarlo como (busca en el Excel)
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={match ? `Buscando «${match}»…` : 'Nombre, tienda o ID'} className="mt-0.5 block w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" />
              </label>
            )}
          </div>
          {match.trim() && catalog && (
            <div className="max-h-64 overflow-y-auto space-y-1">
              {!results.length && <p className="text-[12px] text-slate-500">No hay productos con esas palabras en el Excel. Busca con otra palabra.</p>}
              {results.map((g) => {
                const s = stores.get(g.storeId);
                return (
                  <button
                    key={`${g.storeId}-${g.id}`}
                    type="button"
                    disabled={busy}
                    onClick={() => add({ storeId: g.storeId, storeName: s?.name || '', productId: g.id, name: g.name, size: g.size || null })}
                    className="w-full text-left rounded-lg bg-white border border-slate-200 hover:border-slate-400 p-2 text-[12.5px] disabled:opacity-50"
                  >
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                      <Plus className="w-3.5 h-3.5" /> {g.name}
                      {sizeLabel(g.size) && <span className="font-normal text-slate-600"> · {sizeLabel(g.size)}</span>}
                    </span>
                    <span className="block text-slate-500">
                      {s?.name || `Tienda ${g.storeId}`}
                      {s?.client ? ` (${s.client})` : ''} · ID Pregona {g.id}
                      {g.stockId ? ` · stock ${g.stockId}` : ''}
                    </span>
                    {g.aka.length > 0 && <span className="block text-[11.5px] text-slate-500">Mismo producto en bodega: {g.aka.slice(0, 4).join(', ')}{g.aka.length > 4 ? '…' : ''}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {match.trim() && (
            <form onSubmit={(e) => (e.preventDefault(), add({ storeId: Number(manual.storeId), storeName: stores.get(Number(manual.storeId))?.name || '', productId: Number(manual.productId), name: catalog?.products.find((p) => p.id === Number(manual.productId))?.name || '', size: null }))} className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] text-slate-500">{catalog ? 'O escribe los números:' : 'Escribe los números del Excel de Pregona:'}</span>
              <input inputMode="numeric" value={manual.storeId} onChange={(e) => setManual({ ...manual, storeId: e.target.value.replace(/\D/g, '') })} placeholder="ID Tienda" className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" />
              <input inputMode="numeric" value={manual.productId} onChange={(e) => setManual({ ...manual, productId: e.target.value.replace(/\D/g, '') })} placeholder="ID Pregona" className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" />
              <button type="submit" disabled={busy || !manual.storeId || !manual.productId} className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold inline-flex items-center gap-1 disabled:opacity-40">
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Guardar regla
              </button>
            </form>
          )}
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
