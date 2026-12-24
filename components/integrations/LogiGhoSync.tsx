'use client';

// Integraciones → LogiGho → «Ponerse al día»: the API keys (kept sealed in the server) and the button that compares
// the orders on their way with LogiGho. First it shows what would change; the person applies it.
import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, RefreshCw } from 'lucide-react';
import { statusLabel } from '@/lib/flows';
import type { SyncResult, SyncState } from '@/lib/server/logigho-api';

export interface SyncInfo {
  stores: string[];
  at: string;
  auto: boolean;
  last: SyncState['last'] | null;
  error: { at: string; text: string } | null;
}

const EMPTY = { id: '', secret: '', key: '' };
// The keys file LogiGho gives: LOGIGHO_CLIENT_ID=…, LOGIGHO_CLIENT_SECRET=…, LOGIGHO_API_KEY=…
function readFile(text: string) {
  const v = (name: string) => new RegExp(`LOGIGHO_${name}["']?\\s*[:=]\\s*["']?([^\\s"',]+)`).exec(text)?.[1] || '';
  return { id: v('CLIENT_ID'), secret: v('CLIENT_SECRET'), key: v('API_KEY') };
}

const FIELDS = [
  { id: 'id', label: 'LOGIGHO_CLIENT_ID' },
  { id: 'secret', label: 'LOGIGHO_CLIENT_SECRET' },
  { id: 'key', label: 'LOGIGHO_API_KEY' },
] as const;

const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const orders = (n: number) => `${n} ${n === 1 ? 'pedido' : 'pedidos'}`;
const btn = 'h-10 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50';

async function call(method: string, body?: unknown) {
  const res = await fetch('/api/integrations/logigho/sync', { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || (res.status === 504 ? 'LogiGho tardó demasiado. Intenta de nuevo.' : `HTTP ${res.status}`));
  return d;
}

function Changes({ r }: { r: SyncResult }) {
  const groups = new Map<string, SyncResult['changes']>();
  r.changes.forEach((c) => {
    const k = c.from === c.to ? 'Siguen en su estado, pero se actualiza dónde van' : `${statusLabel(c.from)} → ${statusLabel(c.to)}`;
    groups.set(k, [...(groups.get(k) || []), c]);
  });
  return (
    <div className="space-y-1.5">
      {Array.from(groups.entries()).map(([k, list]) => (
        <details key={k} className="rounded-lg border border-slate-200 bg-white">
          <summary className="cursor-pointer px-3 py-2 text-[13px] text-slate-800">
            <b>{k}</b> · {orders(list.length)}
          </summary>
          <ul className="max-h-56 overflow-y-auto border-t border-slate-100 px-3 py-2 space-y-0.5 text-[12px] text-slate-600">
            {list.map((c) => (
              <li key={c.id} className="break-words">
                <b className="font-medium text-slate-800">{c.number}</b> · guía {c.guide} · LogiGho dice «{c.text}»
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

function Notes({ r }: { r: Pick<SyncResult, 'checked' | 'found' | 'unknown' | 'voided' | 'review' | 'partial' | 'fields' | 'failed'> }) {
  const missing = r.checked - r.found;
  return (
    <ul className="space-y-0.5 text-[12px] text-slate-500">
      {r.partial && <li className="text-amber-700">LogiGho no alcanzó a responder todo: vuelve a consultar para completar.</li>}
      {r.failed > 0 && <li className="text-red-600">{orders(r.failed)} no se pudieron cambiar. Intenta de nuevo.</li>}
      {r.fields ? (
        <li className="text-amber-700 break-words">No reconocí tus guías en lo que respondió LogiGho, así que no se cambió nada. Envía una captura de esto a soporte (no trae datos de clientes): {r.fields.join(' · ')}</li>
      ) : (
        missing > 0 && <li>{orders(missing)} con guía no {missing === 1 ? 'apareció' : 'aparecieron'} en LogiGho.</li>
      )}
      {r.review > 0 && <li>{orders(r.review)} «Archivada» sin saber si se entregó o se devolvió: revísalos a mano.</li>}
      {(r.voided || []).length > 0 && (
        <li className="break-words">
          Guía anulada en LogiGho (no se tocaron): <b className="font-medium text-slate-700">{r.voided.slice(0, 40).join(', ')}</b>
          {r.voided.length > 40 && ` y ${r.voided.length - 40} más`}. Si ya no se van a enviar, cancélalos; si tienen otra guía, cámbiala en el pedido.
        </li>
      )}
      {r.unknown.length > 0 && <li className="break-words">Estados que Konnexa no reconoce (no se tocaron): {r.unknown.map((x) => `«${x}»`).join(', ')}</li>}
    </ul>
  );
}

export default function LogiGhoSync({ info, canManage, reload }: { info: SyncInfo | null; canManage: boolean; reload: () => Promise<unknown> }) {
  const [keys, setKeys] = useState(EMPTY);
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SyncResult | null>(null);

  const run = async (k: string, fn: () => Promise<unknown>) => {
    setBusy(k);
    setError(null);
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const save = () =>
    run('keys', async () => {
      await call('PUT', keys);
      setKeys(EMPTY);
      setEdit(false);
      setResult(null);
      await reload();
    });
  const sync = (apply: boolean) =>
    run(apply ? 'apply' : 'look', async () => {
      setResult((await call('POST', { apply })).result);
      if (apply) await reload();
    });
  const remove = () =>
    run('del', async () => {
      if (!window.confirm('¿Quitar las llaves? Konnexa dejará de consultar los pedidos en LogiGho. Los avisos automáticos siguen igual.')) return;
      await call('DELETE');
      setResult(null);
      await reload();
    });
  // The whole file, chosen or pasted in any of the boxes.
  const fill = (text: string) => {
    const f = readFile(text);
    if (!f.id && !f.secret && !f.key) return false;
    setKeys((k) => ({ id: f.id || k.id, secret: f.secret || k.secret, key: f.key || k.key }));
    return true;
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
      <div>
        <p className="font-semibold text-slate-900 flex items-center gap-1.5">
          Ponerse al día con LogiGho {info && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
        </p>
        <p className="text-[13px] text-slate-500">Konnexa consulta tus guías en LogiGho y corrige los pedidos atrasados, todos juntos. No le escribe a ningún cliente.</p>
      </div>

      {canManage && (!info || edit) && (
        <div className="space-y-2.5">
          <ol className="list-decimal pl-5 space-y-1 text-[13px] text-slate-600">
            <li>
              En LogiGho entra a <b>Logi Connect</b>, crea una aplicación, elige tus tiendas y dale solo el permiso de <b>consultar</b>.
            </li>
            <li>Descarga el archivo de llaves y elígelo aquí. No lo mandes por chat ni por correo.</li>
          </ol>
          <label className="h-10 px-4 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 focus-within:ring-2 focus-within:ring-slate-300">
            <KeyRound className="w-4 h-4" /> Elegir archivo de llaves
            <input
              type="file"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) setError(f.size < 50_000 && fill(await f.text()) ? null : 'Ese archivo no tiene las llaves LOGIGHO_CLIENT_ID, LOGIGHO_CLIENT_SECRET y LOGIGHO_API_KEY.');
              }}
            />
          </label>
          <p className="text-[12px] text-slate-500">O pégalas una por una:</p>
          {FIELDS.map((f) => (
            <input
              key={f.id}
              type="password"
              aria-label={f.label}
              placeholder={f.label}
              value={keys[f.id]}
              onChange={(e) => setKeys({ ...keys, [f.id]: e.target.value.trim() })}
              onPaste={(e) => fill(e.clipboardData.getData('text')) && e.preventDefault()}
              autoComplete="new-password"
              spellCheck={false}
              className="block w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm focus:outline-none focus:border-slate-400"
            />
          ))}
          <div className="flex items-center gap-3">
            <button type="button" onClick={save} disabled={busy !== null || !keys.id || !keys.secret || !keys.key} className={btn}>
              {busy === 'keys' && <Loader2 className="w-4 h-4 animate-spin" />} Guardar y probar
            </button>
            {edit && (
              <button type="button" onClick={() => setEdit(false)} className="text-[13px] text-slate-500 hover:underline">
                Cancelar
              </button>
            )}
          </div>
        </div>
      )}
      {!canManage && !info && <p className="text-[13px] text-slate-500">Pídele al dueño o a un administrador que lo conecte.</p>}

      {info && !edit && (
        <>
          {info.stores.length > 0 && <p className="text-[12px] text-slate-500">Tiendas en LogiGho: {info.stores.join(', ')}</p>}
          {canManage && (
            <button type="button" onClick={() => sync(false)} disabled={busy !== null} className={btn}>
              {busy === 'look' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} {busy === 'look' ? 'Consultando…' : 'Actualizar con LogiGho'}
            </button>
          )}

          {result && (
            <div className="space-y-2" aria-live="polite">
              <p className="text-[13px] font-medium text-slate-900">
                {result.applied
                  ? `Listo: ${orders(result.changes.length)} ${result.changes.length === 1 ? 'actualizado' : 'actualizados'}.`
                  : result.changes.length
                    ? `Revisé ${orders(result.checked)} en camino. Esto cambiaría:`
                    : `Revisé ${orders(result.checked)} en camino: no hay nada por cambiar.`}
              </p>
              {result.changes.length > 0 && <Changes r={result} />}
              <Notes r={result} />
              {!result.applied && result.found > 0 && (result.changes.length > 0 || !info.auto) && (
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => sync(true)} disabled={busy !== null} className={btn}>
                    {busy === 'apply' && <Loader2 className="w-4 h-4 animate-spin" />} {result.changes.length ? `Aplicar a ${orders(result.changes.length)}` : 'Activar revisión automática'}
                  </button>
                  <button type="button" onClick={() => setResult(null)} disabled={busy !== null} className="text-[13px] text-slate-500 hover:underline">
                    Ahora no
                  </button>
                </div>
              )}
              {!result.applied && !info.auto && result.found > 0 && <p className="text-[12px] text-slate-500">Desde ese momento Konnexa lo revisará sola cada 12 horas.</p>}
            </div>
          )}

          {!result && info.last && (
            <div className="space-y-0.5">
              <p className="text-[12px] text-slate-600">
                Última revisión{info.last.auto ? ' automática' : ''}: {when(info.last.at)} · {orders(info.last.moved)} {info.last.moved === 1 ? 'actualizado' : 'actualizados'} de {info.last.checked} en camino.
              </p>
              <Notes r={info.last} />
            </div>
          )}
          {info.auto && <p className="text-[12px] text-emerald-700">Revisión automática activa: cada 12 horas.</p>}
          {info.error && <p className="text-[12px] text-amber-700">La revisión del {when(info.error.at)} falló: {info.error.text}</p>}
          {canManage && (
            <div className="flex gap-4 text-[13px]">
              <button type="button" onClick={() => setEdit(true)} disabled={busy !== null} className="text-slate-600 hover:underline">
                Cambiar llaves
              </button>
              <button type="button" onClick={remove} disabled={busy !== null} className="text-red-600 hover:underline">
                Quitar llaves
              </button>
            </div>
          )}
        </>
      )}
      {error && <p className="text-[13px] text-red-600">{error}</p>}
    </div>
  );
}
