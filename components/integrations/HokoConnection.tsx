'use client';

// Integraciones → Hoko: connect the Hoko account, send confirmed orders on their own, the courier, each product linked
// to a Hoko stock, and the webhook address for the guide updates.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Link2, Loader2, Search, Truck, X } from 'lucide-react';

interface Link {
  stockId: number;
  productId: number | null;
  name: string;
  image: string | null;
  price: number | null;
}
interface Info {
  canManage: boolean;
  connected: boolean;
  email: string | null;
  storeName: string | null;
  autoSend: boolean;
  courier: string;
  webhookUrl: string | null;
  log: { at: string; result: string }[];
  products: { id: string; name: string; image: string | null; kind: 'landing' | 'product'; link: Link | null }[];
}
interface Option extends Link {
  amount: number | null;
  cellar: string | null;
  shared: boolean;
}

async function call<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json' } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}
const cop = (n: number | null) => (n ? `$${Math.round(n).toLocaleString('es-CO')}` : '');
const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const COURIERS: [string, string][] = [
  ['cheapest', 'La más barata para cada envío'],
  ['ENVIA', 'Envía'],
  ['INTERRAPIDISIMO', 'Interrapidísimo'],
  ['COORDINADORA', 'Coordinadora'],
  ['SERVIENTREGA', 'Servientrega'],
  ['HOKO', 'Hoko'],
];

export default function HokoConnection() {
  const [info, setInfo] = useState<Info | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Option[] | null>(null);
  const [copied, setCopied] = useState(false);

  const load = () => call<Info>('/api/integrations/hoko').then(setInfo, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const search = async () => {
    setBusy('search');
    setError(null);
    try {
      setResults((await call<{ results: Option[] }>('/api/integrations/hoko', { method: 'POST', body: JSON.stringify({ q }) })).results);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const link = (productId: string, l: Link | null) =>
    run(`link-${productId}`, () => call('/api/integrations/hoko', { method: 'PATCH', body: JSON.stringify({ productId, link: l }) }).then(() => (setLinking(null), setResults(null), setQ(''))));

  const card = 'bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4';
  if (!info) return <div className={card}>{error ? <p className="text-sm text-red-600">{error}</p> : <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}</div>;

  return (
    <div className={card}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#E4002B]" /> Hoko
          </h3>
          <p className="text-sm text-slate-500 mt-1">Tus pedidos confirmados pasan a Hoko con pago contraentrega, y la guía y su estado vuelven solos a Konnexa.</p>
        </div>
        <span className={`shrink-0 text-[12px] font-semibold rounded-full px-2 py-0.5 ${info.connected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
          {info.connected ? 'Conectado' : 'Sin conectar'}
        </span>
      </div>

      {!info.connected ? (
        info.canManage ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run('connect', () => call('/api/integrations/hoko', { method: 'PUT', body: JSON.stringify({ email, password }) }).then(() => setPassword('')));
            }}
            className="space-y-2"
          >
            <p className="text-[12.5px] text-slate-600">Entra con el correo y la contraseña de tu cuenta de Hoko. La contraseña se guarda cifrada y solo se usa para hablar con Hoko.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Correo de Hoko" autoComplete="off" className="min-w-0 h-10 rounded-lg border border-slate-200 px-3 text-sm" />
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Contraseña de Hoko" autoComplete="new-password" className="min-w-0 h-10 rounded-lg border border-slate-200 px-3 text-sm" />
              <button type="submit" disabled={busy !== null || !email || !password} className="sm:col-span-2 sm:justify-self-start h-10 px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40">
                {busy === 'connect' && <Loader2 className="w-4 h-4 animate-spin" />} Conectar
              </button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-slate-500">El dueño o un administrador de la tienda puede conectar Hoko.</p>
        )
      ) : (
        <>
          <p className="text-[13px] text-slate-700">
            Cuenta <b>{info.email}</b>
            {info.storeName ? ` · tienda ${info.storeName}` : ''}
            {info.canManage && (
              <button type="button" onClick={() => confirm('¿Desconectar Hoko de esta tienda?') && run('off', () => call('/api/integrations/hoko', { method: 'PUT', body: JSON.stringify({ disconnect: true }) }))} className="ml-2 text-[12px] text-slate-500 hover:text-red-600">
                Desconectar
              </button>
            )}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 cursor-pointer">
              <input type="checkbox" checked={info.autoSend} disabled={!info.canManage || busy !== null} onChange={(e) => run('auto', () => call('/api/integrations/hoko', { method: 'PUT', body: JSON.stringify({ autoSend: e.target.checked }) }))} className="mt-0.5 w-4 h-4" />
              <span className="text-[13px] text-slate-700">
                <b>Enviar solos a Hoko</b> los pedidos cuando quedan confirmados. Si lo apagas, los envías con el botón «Enviar a Hoko» en cada pedido.
              </span>
            </label>
            <label className="block rounded-xl border border-slate-200 p-3 text-[13px] text-slate-700">
              Transportadora
              <select value={info.courier} disabled={!info.canManage || busy !== null} onChange={(e) => run('courier', () => call('/api/integrations/hoko', { method: 'PUT', body: JSON.stringify({ courier: e.target.value }) }))} className="mt-1 block w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-[13px]">
                {COURIERS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-slate-500">Si la elegida no llega a ese destino, se usa la más barata.</span>
            </label>
          </div>

          <div className="space-y-2">
            <p className="text-[13px] font-semibold text-slate-900">Productos vinculados</p>
            <p className="text-[12px] text-slate-500">Cada producto de Konnexa se despacha con un <b>stock</b> de Hoko (el mismo producto puede estar en varias bodegas). Las unidades de la oferta pasan como cantidad.</p>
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
                        <CheckCircle2 className="w-3.5 h-3.5" /> {p.link.name} · stock {p.link.stockId}
                      </span>
                    ) : (
                      <span className="text-[12px] text-amber-700">Sin vincular</span>
                    )}
                    {info.canManage && (
                      <button type="button" onClick={() => (setLinking(linking === p.id ? null : p.id), setResults(null), setQ(''))} className="h-8 px-2.5 rounded-lg border border-slate-200 text-[12px] text-slate-700 inline-flex items-center gap-1">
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
                      <form onSubmit={(e) => (e.preventDefault(), search())} className="flex gap-2">
                        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre del producto en Hoko o ID del stock" className="flex-1 h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" />
                        <button type="submit" disabled={busy !== null} className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold inline-flex items-center gap-1">
                          {busy === 'search' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} Buscar
                        </button>
                      </form>
                      {results && !results.length && <p className="text-[12px] text-slate-500">No encontramos stocks. Prueba con otra palabra o pega el ID del stock.</p>}
                      {results?.map((r) => (
                        <button key={`${r.stockId}-${r.shared}`} type="button" onClick={() => link(p.id, r)} className="w-full text-left rounded-lg bg-white border border-slate-200 hover:border-slate-400 p-2 flex items-center gap-2 text-[12.5px]">
                          {r.image ? <img src={r.image} alt="" className="w-9 h-9 rounded object-cover" /> : <span className="w-9 h-9 rounded bg-slate-100" />}
                          <span className="flex-1">
                            <b>{r.name}</b>
                            <span className="block text-slate-500">
                              Stock {r.stockId}
                              {r.amount !== null ? ` · ${r.amount} unidades` : ''}
                              {r.cellar ? ` · ${r.cellar}` : ''}
                              {r.shared ? ' · bodega compartida' : ' · tu bodega'}
                              {r.price ? ` · ${cop(r.price)}` : ''}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {info.webhookUrl && (
            <div className="space-y-1.5">
              <p className="text-[13px] font-semibold text-slate-900">Guía y estados de vuelta</p>
              <p className="text-[12px] text-slate-500">
                En Hoko → <b>Tienda</b> → abajo, <b>WebHooks → Crear webhook</b> (cambio de estado de la guía) y pega esta dirección. Así cada pedido recibe su número de guía y pasa solo a
                Enviado, Entregado o Devuelto, y las novedades quedan en el pedido.
              </p>
              <button type="button" onClick={() => (navigator.clipboard.writeText(info.webhookUrl!).catch(() => {}), setCopied(true), setTimeout(() => setCopied(false), 1500))} className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left font-mono text-[11.5px] break-all hover:bg-slate-100">
                <span className="flex-1">{info.webhookUrl}</span>
                {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <Copy className="w-4 h-4 text-slate-400 shrink-0" />}
              </button>
              {info.log.length > 0 && (
                <details className="text-[12px] text-slate-600">
                  <summary className="cursor-pointer">Últimos avisos de Hoko ({info.log.length})</summary>
                  {info.log.map((l, i) => (
                    <p key={i}>
                      <span className="text-slate-400">{when(l.at)}</span> {l.result}
                    </p>
                  ))}
                </details>
              )}
            </div>
          )}
        </>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
