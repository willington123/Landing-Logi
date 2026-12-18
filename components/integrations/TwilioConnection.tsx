'use client';

// Integraciones → Voz → Twilio: the store's Twilio account, so the team can call customers from Konnexa
// ("Llamar" in each chat and order). Konnexa creates what it needs in the account (an API key and a TwiML App).
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Phone } from 'lucide-react';

interface Info {
  canManage: boolean;
  connected: boolean;
  callerId: string | null;
  account: string | null;
  options: { number: string; label: string }[] | null;
  connectedAt: string | null;
}

async function call<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json' } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}

const input = 'w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-slate-400';

export default function TwilioConnection() {
  const [info, setInfo] = useState<Info | null>(null);
  const [sid, setSid] = useState('');
  const [token, setToken] = useState('');
  const [options, setOptions] = useState<{ number: string; label: string }[] | null>(null);
  const [caller, setCaller] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = () => call<Info>('/api/integrations/twilio').then(setInfo, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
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
      const d = await call<{ options: { number: string; label: string }[] }>('/api/integrations/twilio', { method: 'POST', body: JSON.stringify({ accountSid: sid, authToken: token }) });
      setOptions(d.options);
      setCaller(d.options[0]?.number || '');
    });
  const connect = () =>
    run('connect', async () => {
      await call('/api/integrations/twilio', { method: 'POST', body: JSON.stringify({ accountSid: sid, authToken: token, callerId: caller }) });
      setSid('');
      setToken('');
      setOptions(null);
      await load();
    });
  const change = (n: string) =>
    run('change', async () => {
      await call('/api/integrations/twilio', { method: 'PUT', body: JSON.stringify({ callerId: n }) });
      await load();
      setSaved(true);
    });
  const disconnect = () =>
    run('off', async () => {
      if (!window.confirm('¿Desconectar Twilio? El equipo ya no podrá llamar a los clientes desde Konnexa.')) return;
      await call('/api/integrations/twilio', { method: 'DELETE' });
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
            Llamadas de tu equipo (Twilio)
            {info?.connected && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
          </p>
          <p className="text-[13px] text-slate-500">Tus asesores llaman al celular del cliente desde Konnexa, en el navegador, con el botón «Llamar» de cada chat y pedido. Twilio cobra cada minuto en tu cuenta.</p>
        </div>
      </div>

      {!info && !error && <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}

      {info?.connected && (
        <div className="space-y-3">
          <p className="text-[13px] text-slate-600">
            Conectado a la cuenta <b>{info.account}</b>. Los clientes ven el número <b>{info.callerId}</b>.
          </p>
          {info.canManage && info.options && info.options.length > 1 && (
            <label className="block">
              <span className="text-[12px] text-slate-500">Número que ve el cliente</span>
              <select className={input} value={info.callerId || ''} disabled={busy !== null} onChange={(e) => change(e.target.value)}>
                {info.options.map((o) => (
                  <option key={o.number} value={o.number}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {saved && <p className="text-[12px] text-emerald-700">Guardado.</p>}
          <p className="text-[12px] text-slate-500">Cada llamada queda anotada en las notas del chat del cliente: quién llamó, si contestó y cuánto duró.</p>
          {info.canManage && (
            <button type="button" onClick={disconnect} disabled={busy !== null} className="text-[13px] text-red-600 hover:underline disabled:opacity-60">
              Desconectar
            </button>
          )}
        </div>
      )}

      {info && !info.connected && !info.canManage && <p className="text-[13px] text-slate-500">Pídele al dueño o a un administrador que conecte Twilio.</p>}

      {info && !info.connected && info.canManage && (
        <div className="space-y-3">
          <ol className="list-decimal pl-5 space-y-1 text-[13px] text-slate-600">
            <li>
              Crea tu cuenta en{' '}
              <a href="https://www.twilio.com/try-twilio" target="_blank" rel="noreferrer" className="text-sky-700 hover:underline">
                twilio.com
              </a>{' '}
              y recarga saldo (con la cuenta de prueba solo puedes llamar a números verificados).
            </li>
            <li>
              En Twilio → <b>Voice → Settings → Geo permissions</b>, activa <b>Colombia</b> (y los países a los que vendas).
            </li>
            <li>
              El número que verá el cliente: compra uno en <b>Phone Numbers → Buy a number</b>, o verifica tu celular en <b>Phone Numbers → Verified Caller IDs</b>.
            </li>
            <li>
              Copia el <b>Account SID</b> y el <b>Auth Token</b> de{' '}
              <a href="https://console.twilio.com" target="_blank" rel="noreferrer" className="text-sky-700 hover:underline">
                console.twilio.com
              </a>{' '}
              (Account Info) y pégalos aquí. Konnexa los guarda cifrados.
            </li>
          </ol>
          <input className={input} placeholder="Account SID (AC…)" value={sid} onChange={(e) => setSid(e.target.value.trim())} autoComplete="off" spellCheck={false} />
          <input className={input} type="password" placeholder="Auth Token" value={token} onChange={(e) => setToken(e.target.value.trim())} autoComplete="new-password" />
          {!options && (
            <button type="button" onClick={check} disabled={busy !== null || !sid || !token} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
              {busy === 'check' && <Loader2 className="w-4 h-4 animate-spin" />} Revisar cuenta
            </button>
          )}
          {options && !options.length && (
            <p className="text-[13px] text-amber-800 bg-amber-50 rounded-lg p-3">
              La cuenta está bien, pero no tiene números. Compra uno o verifica tu celular en Twilio (paso 3) y vuelve a tocar «Revisar cuenta».
            </p>
          )}
          {options && !options.length && (
            <button type="button" onClick={check} disabled={busy !== null} className="h-10 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
              {busy === 'check' && <Loader2 className="w-4 h-4 animate-spin" />} Revisar cuenta
            </button>
          )}
          {options && options.length > 0 && (
            <>
              <label className="block">
                <span className="text-[12px] text-slate-500">Número que verá el cliente</span>
                <select className={input} value={caller} onChange={(e) => setCaller(e.target.value)}>
                  {options.map((o) => (
                    <option key={o.number} value={o.number}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={connect} disabled={busy !== null || !caller} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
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
