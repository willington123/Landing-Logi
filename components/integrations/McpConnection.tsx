'use client';

// Integraciones → Claude MCP: a private address that lets Claude (claude.ai, Claude Desktop, Claude Code) read the
// store's orders: how many, in which status, confirmed sales, cancellations… Read-only. The key is in the address.
import React, { useEffect, useState } from 'react';
import { Bot, CheckCircle2, ClipboardCopy, Eye, EyeOff, Loader2, RefreshCw } from 'lucide-react';

interface Info {
  canManage: boolean;
  active: boolean;
  url: string | null;
  baseUrl: string | null;
  key: string | null;
  lastUsedAt: string | null;
  log: { at: string; result: string }[];
}

async function call<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json' } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}

const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const EXAMPLES = ['¿Cuántos pedidos entraron hoy y cuántos se confirmaron?', '¿Cuántos pedidos tengo por despachar?', 'Ventas confirmadas de los últimos 7 días, día por día', '¿Qué producto se cancela más este mes?'];

export default function McpConnection() {
  const [info, setInfo] = useState<Info | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const load = () => call<Info>('/api/integrations/mcp').then(setInfo, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const run = async (k: string, fn: () => Promise<unknown>) => {
    setBusy(k);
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
  const activate = () => run('on', () => call('/api/integrations/mcp', { method: 'POST', body: '{}' }));
  const renew = () => {
    if (!window.confirm('¿Crear una dirección nueva? La actual deja de funcionar y tendrás que volver a conectar Claude.')) return;
    run('new', () => call('/api/integrations/mcp', { method: 'POST', body: '{}' }));
  };
  const off = () => {
    if (!window.confirm('¿Desactivar el conector? Claude dejará de ver los pedidos de esta tienda.')) return;
    run('off', () => call('/api/integrations/mcp', { method: 'DELETE' }));
  };
  const copy = (what: string, text: string) =>
    navigator.clipboard
      .writeText(text)
      .then(() => (setCopied(what), setTimeout(() => setCopied(null), 1500)))
      .catch(() => setError('No se pudo copiar. Selecciona el texto y cópialo a mano.'));

  const hidden = (url: string) => url.replace(/k=.*/, 'k=' + '•'.repeat(16));

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-sm">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
          <Bot className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-slate-900 flex items-center gap-1.5">
            Konnexa en Claude (MCP)
            {info?.active && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
          </p>
          <p className="text-[13px] text-slate-500">
            Pregúntale a Claude por tus pedidos: cuántos hay, confirmados, por despachar, enviados, entregados, cancelados, ventas por día, producto o ciudad. Solo lectura: Claude no cambia nada.
          </p>
        </div>
      </div>

      {!info && !error && <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}

      {info && !info.active &&
        (info.canManage ? (
          <button type="button" onClick={activate} disabled={busy !== null} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
            {busy === 'on' && <Loader2 className="w-4 h-4 animate-spin" />} Activar conector
          </button>
        ) : (
          <p className="text-[13px] text-slate-500">Pídele al dueño o a un administrador que active el conector.</p>
        ))}

      {info?.active && !info.canManage && <p className="text-[13px] text-slate-500">Activo. Solo el dueño o un administrador ven la dirección.</p>}

      {info?.active && info.canManage && info.url && (
        <div className="space-y-3">
          <div>
            <p className="text-[11.5px] font-medium text-slate-500">Dirección del conector (es privada: incluye la llave)</p>
            <div className="mt-1 flex gap-2">
              <button type="button" onClick={() => copy('url', info.url!)} className="flex-1 min-w-0 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left font-mono text-[11.5px] break-all hover:bg-slate-100">
                <span className="flex-1 min-w-0">{show ? info.url : hidden(info.url)}</span>
                {copied === 'url' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <ClipboardCopy className="w-4 h-4 text-slate-400 shrink-0" />}
              </button>
              <button type="button" onClick={() => setShow((v) => !v)} className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 text-slate-500 flex items-center justify-center" aria-label={show ? 'Ocultar' : 'Ver'}>
                {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
              <button type="button" onClick={renew} disabled={busy !== null} className="h-9 px-2.5 shrink-0 rounded-lg border border-slate-200 text-[12px] text-slate-600 inline-flex items-center gap-1 disabled:opacity-50" title="Crear una dirección nueva">
                {busy === 'new' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Nueva
              </button>
            </div>
          </div>

          <div>
            <p className="text-[12px] font-semibold text-slate-700">En claude.ai o Claude Desktop</p>
            <ol className="mt-1 list-decimal pl-5 space-y-1 text-[13px] text-slate-600">
              <li>
                Entra a <b>Configuración → Conectores</b> y toca <b>Agregar conector personalizado</b>.
              </li>
              <li>
                Nombre: <b>Konnexa</b>. URL: pega la dirección de arriba. <b>Agregar</b>.
              </li>
              <li>En un chat nuevo, activa Konnexa en el menú de herramientas y pregunta.</li>
            </ol>
          </div>

          <div>
            <p className="text-[12px] font-semibold text-slate-700">En Claude Code (terminal)</p>
            <button type="button" onClick={() => copy('cli', `claude mcp add --transport http konnexa "${info.url}"`)} className="mt-1 h-9 px-3 rounded-lg border border-slate-200 text-[12.5px] text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50">
              {copied === 'cli' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <ClipboardCopy className="w-4 h-4 text-slate-400" />} Copiar comando
            </button>
          </div>

          <div>
            <p className="text-[12px] font-semibold text-slate-700">Ejemplos de preguntas</p>
            <ul className="mt-1 space-y-0.5 text-[12.5px] text-slate-600">
              {EXAMPLES.map((x) => (
                <li key={x}>«{x}»</li>
              ))}
            </ul>
          </div>

          <p className="text-[12px] text-amber-700">No compartas la dirección: quien la tenga puede leer los pedidos de esta tienda. Si se filtró, toca «Nueva».</p>

          <div>
            <p className="text-[12px] text-slate-600">{info.lastUsedAt ? <>Última consulta de Claude: <b>{when(info.lastUsedAt)}</b></> : 'Claude todavía no ha consultado esta tienda.'}</p>
            {info.log.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-[12px] text-slate-700">
                {info.log.slice(0, 6).map((l, i) => (
                  <li key={i} className="break-words">
                    <span className="text-slate-400">{when(l.at)} · </span>
                    {l.result}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button type="button" onClick={off} disabled={busy !== null} className="text-[13px] text-red-600 hover:underline disabled:opacity-60">
            Desactivar
          </button>
        </div>
      )}

      {error && <p className="text-[13px] text-red-600">{error}</p>}
    </div>
  );
}
