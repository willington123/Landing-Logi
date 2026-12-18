'use client';

// Integraciones → Llamadas → Zadarma: the store's Zadarma account, so the team can call customers from Konnexa
// ("Llamar" in each chat and order). Zadarma rings the chosen line first and then the customer.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Phone } from 'lucide-react';

interface Option {
  sip: string;
  label: string;
}
interface Info {
  canManage: boolean;
  connected: boolean;
  sip: string | null;
  sipLabel: string | null;
  account: string | null;
  balance: string | null;
  results: boolean;
  options: Option[] | null;
}

async function call<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json' } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}

const input = 'w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-slate-400';
const link = 'text-sky-700 hover:underline';

export default function ZadarmaConnection() {
  const [info, setInfo] = useState<Info | null>(null);
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [options, setOptions] = useState<Option[] | null>(null);
  const [money, setMoney] = useState<string | null>(null);
  const [sip, setSip] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = () => call<Info>('/api/integrations/zadarma').then(setInfo, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const run = async (k: string, fn: () => Promise<unknown>) => {
    setBusy(k);
    setError(null);
    setSaved(false);
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const check = () =>
    run('check', async () => {
      const d = await call<{ options: Option[]; balance: string | null }>('/api/integrations/zadarma', { method: 'POST', body: JSON.stringify({ key, secret }) });
      setOptions(d.options);
      setMoney(d.balance);
      setSip(d.options[0]?.sip || '');
    });
  const connect = () =>
    run('connect', async () => {
      await call('/api/integrations/zadarma', { method: 'POST', body: JSON.stringify({ key, secret, sip }) });
      setKey('');
      setSecret('');
      setOptions(null);
      await load();
    });
  const change = (v: string) =>
    run('change', async () => {
      await call('/api/integrations/zadarma', { method: 'PUT', body: JSON.stringify({ sip: v }) });
      await load();
      setSaved(true);
    });
  const disconnect = () =>
    run('off', async () => {
      if (!window.confirm('¿Desconectar Zadarma? El equipo ya no podrá llamar a los clientes desde Konnexa.')) return;
      await call('/api/integrations/zadarma', { method: 'DELETE' });
      await load();
    });

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-sm">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
          <Phone className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-slate-900 flex items-center gap-1.5">
            Llamadas de tu equipo (Zadarma)
            {info?.connected && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
          </p>
          <p className="text-[13px] text-slate-500">
            Tus asesores llaman al celular del cliente con el botón «Llamar» de cada chat y pedido. Primero suena el teléfono de Zadarma del asesor (en Konnexa o en la app Zadarma); al contestar, Zadarma marca al cliente. Zadarma cobra cada minuto de tu saldo.
          </p>
        </div>
      </div>

      {!info && !error && <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}

      {info?.connected && (
        <div className="space-y-3">
          <p className="text-[13px] text-slate-600">
            Conectado a la cuenta <b>{info.account}</b>. Suena primero la línea <b>{info.sipLabel || info.sip}</b>.{info.balance && <> Saldo: <b>{info.balance}</b>.</>}
          </p>
          {info.canManage && info.options && info.options.length > 1 && (
            <label className="block">
              <span className="text-[12px] text-slate-500">Línea que contesta primero</span>
              <select className={input} value={info.sip || ''} disabled={busy !== null} onChange={(e) => change(e.target.value)}>
                {info.options.map((o) => (
                  <option key={o.sip} value={o.sip}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {saved && <p className="text-[12px] text-emerald-700">Guardado.</p>}
          <p className="text-[12px] text-slate-500">
            {info.results
              ? 'Cada llamada queda en las notas del chat del cliente: quién llamó, si contestó y cuánto duró.'
              : 'Cada llamada queda en las notas del chat del cliente (quién llamó). Para anotar también si contestó y cuánto duró, Zadarma necesita su central (PBX) activa; después vuelve a conectar.'}
          </p>
          {info.canManage && (
            <button type="button" onClick={disconnect} disabled={busy !== null} className="text-[13px] text-red-600 hover:underline disabled:opacity-60">
              Desconectar
            </button>
          )}
        </div>
      )}

      {info && !info.connected && !info.canManage && <p className="text-[13px] text-slate-500">Pídele al dueño o a un administrador que conecte Zadarma.</p>}

      {info && !info.connected && info.canManage && (
        <div className="space-y-3">
          <ol className="list-decimal pl-5 space-y-1 text-[13px] text-slate-600">
            <li>
              Crea tu cuenta en{' '}
              <a href="https://zadarma.com/es/" target="_blank" rel="noreferrer" className={link}>
                zadarma.com
              </a>{' '}
              y recarga saldo.
            </li>
            <li>
              El número que verá el cliente: en Zadarma, compra un número de Colombia o agrega tu celular como <b>Caller ID</b> de tu línea SIP (Configuración → Líneas SIP).
            </li>
            <li>
              En{' '}
              <a href="https://my.zadarma.com/api/" target="_blank" rel="noreferrer" className={link}>
                my.zadarma.com → Configuración → API
              </a>
              , genera las claves y copia la <b>Key</b> y el <b>Secret</b>. Pégalos aquí: Konnexa los guarda cifrados.
            </li>
            <li>Opcional: instala la app Zadarma en el celular del asesor con la misma línea, para contestar también desde ahí.</li>
          </ol>
          <input className={input} placeholder="Key" value={key} onChange={(e) => setKey(e.target.value.trim())} autoComplete="off" spellCheck={false} />
          <input className={input} type="password" placeholder="Secret" value={secret} onChange={(e) => setSecret(e.target.value.trim())} autoComplete="new-password" />
          <button type="button" onClick={check} disabled={busy !== null || !key || !secret} className={`h-10 px-4 rounded-lg text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 ${options?.length ? 'border border-slate-200' : 'bg-slate-900 text-white'}`}>
            {busy === 'check' && <Loader2 className="w-4 h-4 animate-spin" />} Revisar cuenta
          </button>
          {options && money && <p className="text-[13px] text-slate-600">Saldo en Zadarma: <b>{money}</b>.</p>}
          {options && !options.length && <p className="text-[13px] text-amber-800 bg-amber-50 rounded-lg p-3">La cuenta está bien, pero no tiene líneas SIP. Crea una en Zadarma (Configuración → Líneas SIP) y vuelve a tocar «Revisar cuenta».</p>}
          {options && options.length > 0 && (
            <>
              <label className="block">
                <span className="text-[12px] text-slate-500">Línea que contesta primero</span>
                <select className={input} value={sip} onChange={(e) => setSip(e.target.value)}>
                  {options.map((o) => (
                    <option key={o.sip} value={o.sip}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={connect} disabled={busy !== null || !sip} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
                {busy === 'connect' && <Loader2 className="w-4 h-4 animate-spin" />} Conectar
              </button>
            </>
          )}
        </div>
      )}

      {error && <p className="text-[13px] text-red-600">{error}</p>}
    </div>
  );
}
