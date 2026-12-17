'use client';

// Integraciones → Pregona → "Productos de Shopify": every Shopify product (with its variant) that has arrived in an
// order, linked once to its Pregona product. Orders from Shopify then go to Pregona line by line.
import React, { useMemo, useState } from 'react';
import { CheckCircle2, Link2, Loader2, ShoppingBag, Wand2, X } from 'lucide-react';
import PregonaPicker, { type PickedLink } from '@/components/integrations/PregonaPicker';
import { groupByStock, sizeLabel, suggestFor, type PregonaCatProduct } from '@/lib/pregona-catalog';

export interface ShopifyRow {
  key: string;
  title: string;
  orders: number;
  link: PickedLink | null;
}
interface Catalog {
  stores: { id: number; name: string; client: string; api: boolean }[];
  products: PregonaCatProduct[];
}

async function save(list: { title: string; link: PickedLink | null }[]) {
  const res = await fetch('/api/integrations/pregona', { method: 'PUT', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shopifyLinks: list }) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
}

export default function PregonaShopify({ rows, catalog, canManage, onSaved }: { rows: ShopifyRow[]; catalog: Catalog | null; canManage: boolean; onSaved: (msg: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({}); // row key → "store:id" | ''

  const stores = useMemo(() => new Map((catalog?.stores || []).map((s) => [s.id, s])), [catalog]);
  const groups = useMemo(() => groupByStock(catalog?.products || []), [catalog]);
  const suggestions = useMemo(
    () => (catalog ? rows.filter((r) => !r.link).map((r) => ({ r, cands: suggestFor(r.title, groups, (id) => stores.get(id)?.api !== false) })).filter((x) => x.cands.length) : []),
    [rows, groups, stores, catalog],
  );
  const gkey = (g: { storeId: number; id: number }) => `${g.storeId}:${g.id}`;
  const chosen = (k: string, first: string) => (k in choice ? choice[k] : first);
  const pending = rows.filter((r) => !r.link).length;

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await fn());
      setOpen(null);
      setAuto(false);
      setChoice({});
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const pick = (r: ShopifyRow, l: PickedLink | null) => run(async () => (await save([{ title: r.title, link: l }]), l ? `Listo: «${r.title}» se envía como ${l.name || `ID ${l.productId}`}.` : `Quitamos el vínculo de «${r.title}».`));
  const linkAll = () =>
    run(async () => {
      const list = suggestions
        .map(({ r, cands }) => ({ r, k: chosen(r.key, gkey(cands[0])) }))
        .filter((x) => x.k)
        .map(({ r, k }) => {
          const g = groups.find((x) => gkey(x) === k)!;
          return { title: r.title, link: { storeId: g.storeId, storeName: stores.get(g.storeId)?.name || '', productId: g.id, name: g.name, size: g.size || null } };
        });
      await save(list);
      return `Listo: ${list.length} ${list.length === 1 ? 'producto de Shopify vinculado' : 'productos de Shopify vinculados'}.`;
    });
  const autoCount = suggestions.filter(({ r, cands }) => chosen(r.key, gkey(cands[0]))).length;

  return (
    <div className="space-y-2">
      <p className="text-[13px] font-semibold text-slate-900 flex items-center gap-1.5">
        <ShoppingBag className="w-4 h-4 text-[#008060]" /> Productos de Shopify
      </p>
      <p className="text-[12px] text-slate-500">
        Cada producto (con su variante) que llega en un pedido de Shopify aparece aquí. Vincúlalo una vez con su producto de Pregona y los pedidos de Shopify viajan solos, aunque traigan varios productos.
      </p>
      {!rows.length ? (
        <p className="text-[12.5px] text-slate-500">Aún no han llegado pedidos de Shopify. Cuando lleguen, sus productos aparecen aquí para vincularlos.</p>
      ) : (
        <>
          {canManage && catalog && suggestions.length > 0 && (
            <button type="button" onClick={() => setAuto(!auto)} className={`h-9 px-3 rounded-lg border text-[12.5px] font-semibold inline-flex items-center gap-1.5 ${auto ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-800 hover:bg-slate-50'}`}>
              <Wand2 className="w-3.5 h-3.5" /> Vincular automáticamente ({suggestions.length})
            </button>
          )}
          {auto && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <p className="text-[12.5px] text-slate-600">Estos productos de Shopify tienen un nombre parecido en el Excel. Revisa cada uno; si no va, elige «No vincular».</p>
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                {suggestions.map(({ r, cands }) => (
                  <div key={r.key} className="p-2 space-y-1">
                    <p className="text-[13px] font-medium text-slate-900">{r.title}</p>
                    <select value={chosen(r.key, gkey(cands[0]))} onChange={(e) => setChoice({ ...choice, [r.key]: e.target.value })} aria-label={`Producto de Pregona para ${r.title}`} className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-[12.5px]">
                      {cands.map((c) => (
                        <option key={gkey(c)} value={gkey(c)}>
                          {c.name}
                          {sizeLabel(c.size) ? ` · ${sizeLabel(c.size)}` : ''} — {stores.get(c.storeId)?.name || `tienda ${c.storeId}`} (ID {c.id})
                        </option>
                      ))}
                      <option value="">No vincular</option>
                    </select>
                  </div>
                ))}
              </div>
              <button type="button" onClick={linkAll} disabled={busy || !autoCount} className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Vincular {autoCount}
              </button>
            </div>
          )}
          <p className="text-[12px] text-slate-600">
            {rows.length - pending} de {rows.length} vinculados{pending ? ` · faltan ${pending}` : ''}
          </p>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 max-h-[28rem] overflow-y-auto">
            {rows.map((r) => (
              <div key={r.key} className="p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-slate-900 flex-1 min-w-[160px]">
                    {r.title}
                    {r.orders > 0 && <span className="ml-1 text-[11px] font-normal text-slate-400">{r.orders} {r.orders === 1 ? 'pedido' : 'pedidos'}</span>}
                  </span>
                  {r.link ? (
                    <span className="text-[12px] text-emerald-700 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {r.link.name || `Producto ${r.link.productId}`}
                      {sizeLabel(r.link.size || '') ? ` · ${sizeLabel(r.link.size || '')}` : ''} · {r.link.storeName || `tienda ${r.link.storeId}`}
                    </span>
                  ) : (
                    <span className="text-[12px] text-amber-700">Sin vincular</span>
                  )}
                  {canManage && catalog && (
                    <button type="button" onClick={() => setOpen(open === r.key ? null : r.key)} className="h-8 px-2.5 rounded-lg border border-slate-200 text-[12px] text-slate-700 inline-flex items-center gap-1">
                      <Link2 className="w-3.5 h-3.5" /> {r.link ? 'Cambiar' : 'Vincular'}
                    </button>
                  )}
                  {canManage && r.link && (
                    <button type="button" aria-label={`Quitar vínculo de ${r.title}`} disabled={busy} onClick={() => pick(r, null)} className="h-8 w-8 rounded-lg text-slate-400 hover:text-red-600 inline-flex items-center justify-center">
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {open === r.key && catalog && (
                  <div className="rounded-lg bg-slate-50 p-2">
                    <PregonaPicker catalog={catalog} initial={r.title.split(' - ')[0]} disabled={busy} onPick={(l) => pick(r, l)} />
                  </div>
                )}
              </div>
            ))}
          </div>
          {!catalog && <p className="text-[12px] text-amber-700">Sube el Excel de Pregona para poder vincularlos.</p>}
        </>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
