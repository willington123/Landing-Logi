'use client';

// Integraciones → Pregona: the private key Pregona gives, when orders go on their own, Pregona's Excel of stores and
// products, and each Konnexa product linked to its product (and size) in Pregona.
import PregonaHook, { type PregonaHookInfo } from '@/components/integrations/PregonaHook';
import React, { useEffect, useMemo, useState } from 'react';
import PregonaBulk from '@/components/integrations/PregonaBulk';
import PregonaRules from '@/components/integrations/PregonaRules';
import PregonaShopify, { type ShopifyRow } from '@/components/integrations/PregonaShopify';
import { groupByStock, sizeLabel } from '@/lib/pregona-catalog';
import { CheckCircle2, FileSpreadsheet, Link2, Loader2, Search, Send, X } from 'lucide-react';

interface Link {
  storeId: number;
  storeName: string;
  productId: number;
  name: string;
  size?: string | null;
}
interface Catalog {
  at: string;
  fileName?: string | null;
  stores: { id: number; name: string; client: string; api: boolean }[];
  products: { id: number; storeId: number; name: string; size: string; stockId: string }[];
}
interface Info {
  canManage: boolean;
  connected: boolean;
  fuente: string | null;
  autoSend: 'off' | 'created' | 'confirmed';
  catalog: Catalog | null;
  products: { id: string; name: string; image: string | null; kind: 'landing' | 'product'; link: Link | null }[];
  rules: { match: string; link: Link }[];
  unmatched: string[];
  shopify: ShopifyRow[];
  hook: PregonaHookInfo | null;
}

async function call<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const MODES: [Info['autoSend'], string, string][] = [
  ['confirmed', 'Cuando el pedido queda confirmado', 'Recomendado: solo sale lo que el cliente confirmó (llamada, WhatsApp o tu equipo).'],
  ['created', 'Apenas entra el pedido', 'Como pide el manual de Pregona. Pregona hace su propia confirmación si tu cliente la usa.'],
  ['off', 'Yo los envío con el botón', 'En cada pedido aparece «Enviar a Pregona».'],
];

export default function PregonaConnection() {
  const [info, setInfo] = useState<Info | null>(null);
  const [key, setKey] = useState('');
  const [fuente, setFuente] = useState('SECRET_PREGONA_ALL');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [manual, setManual] = useState({ storeId: '', productId: '' });

  const load = () => call<Info>('/api/integrations/pregona').then(setInfo, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const run = async (k: string, fn: () => Promise<unknown>) => {
    setBusy(k);
    setError(null);
    setNote(null);
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const put = (body: object) => call('/api/integrations/pregona', { method: 'PUT', body: JSON.stringify(body) });
  const link = (productId: string, l: Link | null) =>
    run(`link-${productId}`, () => call('/api/integrations/pregona', { method: 'PATCH', body: JSON.stringify({ productId, link: l }) }).then(() => (setLinking(null), setQ(''), setManual({ storeId: '', productId: '' }))));
  const upload = (file: File) =>
    run('excel', async () => {
      const res = await fetch(`/api/integrations/pregona?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: await file.arrayBuffer(), headers: { 'Content-Type': 'application/octet-stream' } });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      setNote(`Listo: ${d.stores} tiendas y ${d.products} productos.`);
    });

  const stores = useMemo(() => new Map((info?.catalog?.stores || []).map((s) => [s.id, s])), [info?.catalog]);
  const matches = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    if (!info?.catalog || !words.length) return [];
    return groupByStock(info.catalog.products)
      .filter((p) => {
        const s = stores.get(p.storeId);
        const hay = plain(`${p.name} ${p.aka.join(' ')} ${p.size} ${p.ids.join(' ')} ${p.stockId} ${s?.name || ''} ${s?.client || ''} ${p.storeId}`);
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 40);
  }, [q, info?.catalog, stores]);

  const card = 'bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4';
  if (!info) return <div className={card}>{error ? <p className="text-sm text-red-600">{error}</p> : <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}</div>;
  const linked = info.products.filter((p) => p.link).length;

  return (
    <div className={card}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Send className="w-4 h-4 text-indigo-600" /> Pregona
          </h3>
          <p className="text-sm text-slate-500 mt-1">Tus pedidos pasan a Pregona como una venta digitada a mano: Pregona los revisa, los aprueba y salen con guía.</p>
        </div>
        <span className={`shrink-0 text-[12px] font-semibold rounded-full px-2 py-0.5 ${info.connected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{info.connected ? 'Conectado' : 'Sin conectar'}</span>
      </div>

      {!info.connected ? (
        info.canManage ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run('connect', () => put({ key, fuente }).then(() => setKey('')));
            }}
            className="space-y-2"
          >
            <p className="text-[12.5px] text-slate-600">
              Pega la <b>llave</b> que te dio Pregona (te la mandan por un medio privado). Se guarda cifrada y nunca se vuelve a mostrar. No la mandes por chat ni la pegues en otro lado.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Llave de Pregona" autoComplete="new-password" className="min-w-0 h-10 rounded-lg border border-slate-200 px-3 text-sm" />
              <input value={fuente} onChange={(e) => setFuente(e.target.value.toUpperCase())} placeholder="Fuente, ej. SECRET_PREGONA_ALL" aria-label="Fuente (nombre de tu página en Pregona)" className="min-w-0 h-10 rounded-lg border border-slate-200 px-3 text-sm font-mono" />
              <button type="submit" disabled={busy !== null || !key.trim() || !fuente.trim()} className="sm:col-span-2 sm:justify-self-start h-10 px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40">
                {busy === 'connect' && <Loader2 className="w-4 h-4 animate-spin" />} Conectar
              </button>
            </div>
            <p className="text-[11.5px] text-slate-500">«Fuente» es el nombre de tu página que aparece en el manual de Pregona (campo fuente).</p>
          </form>
        ) : (
          <p className="text-sm text-slate-500">El dueño o un administrador de la tienda puede conectar Pregona.</p>
        )
      ) : (
        <>
          <p className="text-[13px] text-slate-700">
            Fuente <b className="font-mono">{info.fuente}</b> · {linked} de {info.products.length} productos vinculados
            {info.canManage && (
              <button type="button" onClick={() => confirm('¿Desconectar Pregona de esta tienda? Se borra la llave guardada.') && run('off', () => put({ disconnect: true }))} className="ml-2 text-[12px] text-slate-500 hover:text-red-600">
                Desconectar
              </button>
            )}
          </p>

          <fieldset className="space-y-1.5" disabled={!info.canManage || busy !== null}>
            <legend className="text-[13px] font-semibold text-slate-900 mb-1">¿Cuándo pasa cada pedido a Pregona?</legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {MODES.map(([v, title, sub]) => (
                <label key={v} className={`flex items-start gap-2 rounded-xl border p-3 cursor-pointer ${info.autoSend === v ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}`}>
                  <input type="radio" name="pregona-auto" checked={info.autoSend === v} onChange={() => run('auto', () => put({ autoSend: v }))} className="mt-0.5" />
                  <span className="text-[12.5px] text-slate-700">
                    <b className="block text-slate-900">{title}</b>
                    {sub}
                  </span>
                </label>
              ))}
            </div>
            <p className="text-[11.5px] text-slate-500">Si cancelas un pedido en Konnexa, también se cancela en Pregona (si aún no tiene guía).</p>
          </fieldset>

          <div className="space-y-2">
            <p className="text-[13px] font-semibold text-slate-900 flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> Excel de tiendas y productos
            </p>
            <p className="text-[12px] text-slate-500">
              Sube el Excel que te mandó Pregona («Tiendas y productos»). Así eliges cada producto por su nombre. Cuando Pregona te mande uno nuevo, súbelo otra vez.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {info.canManage && (
                <label className={`h-9 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
                  {busy === 'excel' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />} {info.catalog ? 'Subir Excel nuevo' : 'Subir Excel'}
                  <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => (e.target.files?.[0] && upload(e.target.files[0]), (e.target.value = ''))} />
                </label>
              )}
              {info.catalog ? (
                <span className="text-[12px] text-slate-600">
                  {info.catalog.fileName ? `${info.catalog.fileName} · ` : ''}
                  {info.catalog.stores.length} tiendas · {info.catalog.products.length} productos · {new Date(info.catalog.at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' })}
                </span>
              ) : (
                <span className="text-[12px] text-amber-700">Sin Excel: puedes escribir los ID a mano.</span>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[13px] font-semibold text-slate-900">Productos vinculados</p>
            <p className="text-[12px] text-slate-500">
              Cada producto de Konnexa se envía con su <b>ID Pregona</b> (cada talla tiene su propio ID) y su <b>tienda</b>. Las unidades de la oferta pasan como cantidad y el total del pedido como valor.
            </p>
            {info.canManage && info.catalog && <PregonaBulk catalog={info.catalog} products={info.products} onDone={(msg) => (setNote(msg), load())} />}
            {!info.products.length && <p className="text-[13px] text-slate-500">Aún no tienes landings ni productos.</p>}
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {info.products.map((p) => (
                <div key={p.id} className="p-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-slate-900 flex-1 min-w-[160px]">
                      {p.name} <span className="text-[10px] uppercase text-slate-400">{p.kind === 'product' ? 'WhatsApp' : 'Landing'}</span>
                    </span>
                    {p.link ? (
                      <span className="text-[12px] text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> {p.link.name || `Producto ${p.link.productId}`}
                        {p.link.size ? ` · ${p.link.size}` : ''} · {p.link.storeName || `tienda ${p.link.storeId}`}
                      </span>
                    ) : (
                      <span className="text-[12px] text-amber-700">Sin vincular</span>
                    )}
                    {info.canManage && (
                      <button type="button" onClick={() => (setLinking(linking === p.id ? null : p.id), setQ(''))} className="h-8 px-2.5 rounded-lg border border-slate-200 text-[12px] text-slate-700 inline-flex items-center gap-1">
                        <Link2 className="w-3.5 h-3.5" /> {p.link ? 'Cambiar' : 'Vincular'}
                      </button>
                    )}
                    {info.canManage && p.link && (
                      <button type="button" aria-label="Quitar vínculo" onClick={() => link(p.id, null)} className="h-8 w-8 rounded-lg text-slate-400 hover:text-red-600 inline-flex items-center justify-center">
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  {linking === p.id && (
                    <div className="rounded-lg bg-slate-50 p-2 space-y-2">
                      {info.catalog && (
                        <>
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca por producto, talla, tienda o ID" className="w-full h-9 rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-[13px]" />
                          </div>
                          {q.trim() && !matches.length && <p className="text-[12px] text-slate-500">No hay productos con esas palabras en el Excel.</p>}
                          <div className="max-h-72 overflow-y-auto space-y-1">
                            {matches.map((m) => {
                              const s = stores.get(m.storeId);
                              const off = s ? !s.api : false;
                              return (
                                <button
                                  key={`${m.storeId}-${m.id}`}
                                  type="button"
                                  disabled={off || busy !== null}
                                  onClick={() => link(p.id, { storeId: m.storeId, storeName: s?.name || '', productId: m.id, name: m.name, size: m.size || null })}
                                  className="w-full text-left rounded-lg bg-white border border-slate-200 hover:border-slate-400 p-2 text-[12.5px] disabled:opacity-50 disabled:hover:border-slate-200"
                                >
                                  <b>{m.name}</b>
                                  {sizeLabel(m.size) ? <span className="text-slate-600"> · talla {sizeLabel(m.size)}</span> : null}
                                  <span className="block text-slate-500">
                                    {s?.name || `Tienda ${m.storeId}`}
                                    {s?.client ? ` (${s.client})` : ''} · ID Pregona {m.id}
                                    {off && <span className="text-red-600"> · esta tienda aún no recibe ventas por API</span>}
                                  </span>
                                  {m.aka.length > 0 && <span className="block text-[11.5px] text-slate-500">Mismo producto en bodega: {m.aka.slice(0, 4).join(', ')}{m.aka.length > 4 ? '…' : ''}</span>}
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const storeId = Number(manual.storeId);
                          const s = stores.get(storeId);
                          const prod = info.catalog?.products.find((x) => x.id === Number(manual.productId) && x.storeId === storeId);
                          link(p.id, { storeId, storeName: s?.name || '', productId: Number(manual.productId), name: prod?.name || '', size: prod?.size || null });
                        }}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <span className="text-[12px] text-slate-500 w-full">{info.catalog ? 'O escribe los números a mano:' : 'Escribe los números del Excel de Pregona:'}</span>
                        <input inputMode="numeric" value={manual.storeId} onChange={(e) => setManual({ ...manual, storeId: e.target.value.replace(/\D/g, '') })} placeholder="ID Tienda" className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" />
                        <input inputMode="numeric" value={manual.productId} onChange={(e) => setManual({ ...manual, productId: e.target.value.replace(/\D/g, '') })} placeholder="ID Pregona" className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" />
                        <button type="submit" disabled={busy !== null || !manual.storeId || !manual.productId} className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold disabled:opacity-40">
                          Guardar
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <PregonaShopify rows={info.shopify || []} catalog={info.catalog} canManage={info.canManage} onSaved={(msg) => (setNote(msg), load())} />

          <PregonaRules rules={info.rules || []} unmatched={info.unmatched || []} catalog={info.catalog} canManage={info.canManage} onSaved={(msg) => (setNote(msg), load())} />

          {info.hook && <PregonaHook hook={info.hook} onChanged={(msg) => (setNote(msg), load())} />}

          <div className="rounded-xl bg-amber-50/70 border border-amber-100 p-3 text-[12.5px] text-amber-900 space-y-1">
            <b>Antes de vender de verdad</b>
            <p>1. Pregona pide hacer pruebas juntos: avísales, envía uno o dos pedidos de prueba y luego cancélalos.</p>
            <p>2. Los datos del cliente viajan solos desde Konnexa: nombre, celular, ciudad, dirección y barrio (sale de la dirección; si no tiene, va la ciudad). La cédula solo se envía si el pedido la tiene.</p>
          </div>
        </>
      )}
      {note && <p className="text-sm text-emerald-700">{note}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
