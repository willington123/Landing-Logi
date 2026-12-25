'use client';

// Admin plataforma → IA: the one Claude key every store uses, the balance loaded in Anthropic and who spends it.
import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { Skeleton } from '@/components/layout/Loading';
import { Bar, LOW, time, usd } from '@/components/automations/AiCredit';
import { adminCall, card } from '@/components/admin/shared';

interface Data {
  key: { source: 'env' | 'store'; masked: string } | null;
  health: { problem: 'no_credit' | 'bad_key' | null; at?: string };
  spend: { month: number; balance: number | null; balanceAt: string | null; left: number | null };
  stores: { id: string; name: string; usd: number; replies: number | null; saver: number; hadKey: boolean }[];
}

const field = 'h-10 text-[13px] bg-white border border-slate-200 rounded-lg px-3 outline-none focus:border-brand-navy/40 focus:ring-2 focus:ring-brand-navy/10';
const button = 'h-10 px-4 rounded-lg bg-brand-navy text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40';
const link = 'text-[12.5px] font-semibold text-brand-navy hover:underline inline-flex items-center gap-1';

export default function AiPanel({ onDenied }: { onDenied: () => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [key, setKey] = useState('');
  const [balance, setBalance] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setD(await adminCall('/api/admin/ai'));
    } catch (e: any) {
      if (e.status === 401 || e.status === 403) onDenied();
      else setMsg({ ok: false, text: e.message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (what: string, method: string, body: unknown, done: string) => {
    setBusy(what);
    setMsg(null);
    try {
      await adminCall('/api/admin/ai', body, method);
      setKey('');
      setBalance('');
      setMsg({ ok: true, text: done });
      await load();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy('');
    }
  };

  if (!d) return msg ? <p className="py-16 text-center text-sm text-slate-500">{msg.text}</p> : <Skeleton shape="form" />;
  const s = d.spend;
  const moved = d.stores.filter((x) => x.hadKey).length;
  return (
    <div className="space-y-4">
      {msg && <p className={`rounded-xl px-4 py-2.5 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      <div className="grid lg:grid-cols-2 gap-4">
        <section className={`${card} p-5 space-y-3`}>
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-slate-900">Clave de Claude</h2>
            <span className={`shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full ${!d.key || d.health.problem === 'bad_key' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
              {!d.key ? 'Falta la clave' : d.health.problem === 'bad_key' ? 'No funciona' : 'Conectada'}
            </span>
          </div>
          <p className="text-[13px] text-slate-600">Todas las tiendas usan esta clave, cada una hasta las respuestas de IA de su plan. Después, las que pagan siguen en modo económico. Ninguna puede verla ni poner otra.</p>
          {d.key && (
            <p className="text-[12.5px] text-slate-500">
              En uso: <span className="font-mono">{d.key.masked}</span> · {d.key.source === 'env' ? 'puesta en Vercel' : 'guardada aquí, cifrada'}
            </p>
          )}
          <form
            className="flex flex-col sm:flex-row gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run('key', 'PUT', { apiKey: key }, 'Clave guardada. Todas las tiendas la usan desde ya.');
            }}
          >
            <input className={`${field} sm:flex-1 min-w-0`} type="password" autoComplete="off" placeholder="sk-ant-…" aria-label="Clave de Claude" value={key} onChange={(e) => setKey(e.target.value)} />
            <button className={button} disabled={Boolean(busy) || !key.trim()}>
              {busy === 'key' && <Loader2 className="w-4 h-4 animate-spin" />} {d.key ? 'Cambiar clave' : 'Guardar clave'}
            </button>
          </form>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <a className={link} href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
              Crear una clave <ExternalLink className="w-3 h-3" />
            </a>
            {d.key?.source === 'store' && (
              <button
                type="button"
                className="text-[12.5px] font-semibold text-red-600 hover:underline"
                disabled={Boolean(busy)}
                onClick={() => confirm('¿Quitar la clave guardada aquí? Si no hay otra en Vercel, el asistente deja de responder en todas las tiendas.') && run('del', 'DELETE', undefined, 'Clave quitada.')}
              >
                Quitar
              </button>
            )}
          </div>
        </section>

        <section className={`${card} p-5 space-y-3`}>
          <h2 className="text-[15px] font-semibold text-slate-900">Saldo en Anthropic</h2>
          {d.health.problem === 'no_credit' && <p className="text-[13px] font-semibold text-red-700">Se acabaron los créditos{d.health.at ? ` (${time(d.health.at)})` : ''}: el asistente no responde en ninguna tienda. Recarga y escribe abajo cuánto cargaste.</p>}
          {s.balance !== null && s.left !== null ? (
            <>
              <Bar pct={Math.min(100, (s.left / s.balance) * 100)} warn={LOW(s)} />
              <p className="text-[13px] text-slate-600">
                Quedan unos <b>{usd(s.left)}</b> de {usd(s.balance)} que cargaste el {time(s.balanceAt || undefined)}
              </p>
            </>
          ) : (
            <p className="text-[13px] text-slate-600">Escribe cuánto saldo tienes y Konnexa te avisa antes de que se acabe.</p>
          )}
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run('balance', 'PUT', { balance }, 'Saldo guardado.');
            }}
          >
            <input className={`${field} w-32`} inputMode="decimal" placeholder="US$ 20" aria-label="Saldo en dólares" value={balance} onChange={(e) => setBalance(e.target.value.replace(/[^\d.,]/g, ''))} />
            <button className={button} disabled={Boolean(busy) || !balance}>
              {busy === 'balance' && <Loader2 className="w-4 h-4 animate-spin" />} Guardar saldo
            </button>
            <a className={link} href="https://console.anthropic.com/settings/billing" target="_blank" rel="noreferrer">
              Ver y recargar <ExternalLink className="w-3 h-3" />
            </a>
          </form>
          <p className="text-[11.5px] text-slate-500">Anthropic no deja leer el saldo: cópialo de su página cada vez que recargues. Con la recarga automática activada allá, el asistente no se detiene.</p>
        </section>
      </div>

      <section className={card}>
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-slate-900">Gasto de este mes por tienda</h2>
          <p className="text-[13px] text-slate-600">
            Total ≈ <b className="text-slate-900">{usd(s.month)}</b>
          </p>
        </div>
        {d.stores.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-slate-500">
                  <th className="px-4 py-2 font-medium">Tienda</th>
                  <th className="px-4 py-2 font-medium text-right">Respuestas</th>
                  <th className="px-4 py-2 font-medium text-right">Costo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {d.stores.map((x) => (
                  <tr key={x.id}>
                    <td className="px-4 py-3 text-slate-900">
                      {x.name}
                      {x.hadKey && <span className="block text-[12px] text-amber-700">Tenía clave propia, ya no se usa</span>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{x.replies === null ? '—' : x.replies.toLocaleString('es-CO')}{x.saver > 0 && <span className="block text-[11px] text-slate-500">+{x.saver.toLocaleString('es-CO')} en económico</span>}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{usd(x.usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-6 text-center text-[13px] text-slate-500">Ninguna tienda ha usado la IA este mes.</p>
        )}
        <p className="px-4 py-3 border-t border-slate-100 text-[11.5px] text-slate-500">
          Cálculo a precios de lista; puede variar un poco del cobro real. Las respuestas incluidas en cada plan se cambian en Tiendas → Planes.
          {moved > 0 && ' En las tiendas que tenían clave propia, el gasto de antes de este cambio lo pagaron ellas.'}
        </p>
      </section>
    </div>
  );
}
