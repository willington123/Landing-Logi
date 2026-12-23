'use client';

// Daily summary by WhatsApp for the owner: phones, time, how it looks today and the template Meta must approve.
import React, { useEffect, useState } from 'react';
import { Skeleton } from '@/components/layout/Loading';
import { CheckCircle2, Loader2, Plus, Send, Sunset, Trash2 } from 'lucide-react';
import { ManagerFields, ManagersNote } from '@/components/account/ManagersOnly';
import { isCloud } from '@/lib/cloud';
import { TIMEZONES } from '@/lib/crm';
import { MAX_PHONES, SUMMARY_TIMES, tellsYesterday, type DailySummarySettings, type DailySummaryState } from '@/lib/daily-summary';

interface Data {
  settings: DailySummarySettings;
  state: DailySummaryState;
  preview: string;
  connected: boolean;
  template: string | null;
}

const hour = (t: string) => {
  const h = Number(t.slice(0, 2));
  return `${h % 12 || 12}:00 ${h < 12 ? 'a. m.' : 'p. m.'}`;
};

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, cache: 'no-store', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}

const field = 'h-10 border border-slate-200 rounded-xl px-3 text-sm bg-white';
const secondary = 'h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-50';

export default function DailySummary() {
  const [data, setData] = useState<Data | null>(null);
  const [cfg, setCfg] = useState<DailySummarySettings | null>(null);
  const [cloud, setCloud] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'test' | 'template' | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    isCloud().then((c) => {
      setCloud(c);
      if (!c) return;
      call('/api/whatsapp/summary', 'GET')
        .then((d) => {
          setData(d);
          setCfg(d.settings);
        })
        .catch((e) => setError(e.message));
    });
  }, []);

  if (cloud === false) return null;

  const run = async (what: NonNullable<typeof busy>, fn: () => Promise<{ ok: boolean; text: string }>) => {
    setBusy(what);
    setMsg(null);
    try {
      setMsg(await fn());
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };
  const save = (next: DailySummarySettings) =>
    run('save', async () => {
      const d = await call('/api/whatsapp/summary', 'PUT', { settings: next });
      setData((cur) => cur && { ...cur, settings: d.settings, state: d.state, preview: d.preview });
      setCfg(d.settings);
      const s: DailySummarySettings = d.settings;
      if (!s.enabled) return { ok: true, text: 'Guardado. El resumen está apagado.' };
      const today = new Date().toLocaleDateString('en-CA', { timeZone: s.timezone });
      return { ok: true, text: `Guardado. El próximo sale ${d.state.lastDay === today ? 'mañana' : 'hoy'} a las ${hour(s.time)}` };
    });
  const test = () =>
    run('test', async () => {
      const d = await call('/api/whatsapp/summary', 'POST');
      setData((cur) => cur && { ...cur, state: d.state });
      const failed = (d.state as DailySummaryState).last!.results.filter((r) => !r.ok);
      return failed.length ? { ok: false, text: failed.map((r) => `+${r.phone}: ${r.error}`).join(' · ') } : { ok: true, text: 'Enviado. Debe llegar en unos segundos.' };
    });
  const createTemplate = () =>
    run('template', async () => {
      const d = await call('/api/integrations/whatsapp/templates', 'POST', { preset: 'summary' });
      setData((cur) => cur && { ...cur, template: d.template?.status || 'PENDING' });
      return { ok: true, text: 'Plantilla enviada a Meta para revisión.' };
    });

  const set = (patch: Partial<DailySummarySettings>) => cfg && setCfg({ ...cfg, ...patch });
  const dirty = Boolean(cfg && data && JSON.stringify(cfg) !== JSON.stringify(data.settings));
  const phones = cfg?.phones.length ? cfg.phones : [''];
  const last = data?.state.last;

  return (
    <section id="resumen" className="scroll-mt-20 bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 md:p-6 space-y-5">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
          <Sunset className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-slate-900">Resumen diario por WhatsApp</h2>
          <p className="text-[13px] text-slate-500">Cada día te llega al celular cuánto vendiste y qué quedó pendiente en esta tienda.</p>
        </div>
        {cfg && (
          <ManagerFields>
            <button
              type="button"
              role="switch"
              aria-checked={cfg.enabled}
              aria-label="Activar resumen diario"
              onClick={() => set({ enabled: !cfg.enabled })}
              className={`relative w-10 h-6 rounded-full transition shrink-0 ${cfg.enabled ? 'bg-emerald-500' : 'bg-slate-300'}`}
            >
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition ${cfg.enabled ? 'translate-x-4' : ''}`} />
            </button>
          </ManagerFields>
        )}
      </div>

      {error && <p className="text-sm text-red-600">No se pudo cargar: {error}</p>}
      {!data && !error && <Skeleton shape="form" />}

      {cfg && data && (
        <div className="grid lg:grid-cols-2 gap-6 items-start">
          <ManagerFields className="space-y-5">
            <ManagersNote />
            {!data.connected && <p className="text-[13px] text-amber-800">Primero conecta el WhatsApp de la tienda en Integraciones.</p>}
            <div className="space-y-2">
              <p className="text-[13px] font-medium text-slate-700">Celulares que lo reciben</p>
              {phones.map((p, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    type="tel"
                    value={p}
                    onChange={(e) => set({ phones: phones.map((x, j) => (j === i ? e.target.value : x)) })}
                    placeholder="300 123 4567"
                    aria-label={`Celular ${i + 1}`}
                    className={`${field} flex-1 min-w-0`}
                  />
                  {phones.length > 1 && (
                    <button type="button" onClick={() => set({ phones: phones.filter((_, j) => j !== i) })} aria-label={`Quitar celular ${i + 1}`} className="w-10 h-10 rounded-xl text-slate-400 hover:text-red-600 hover:bg-slate-50 flex items-center justify-center">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              {phones.length < MAX_PHONES && (
                <button type="button" onClick={() => set({ phones: [...phones, ''] })} className="h-9 inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-700 hover:text-slate-900">
                  <Plus className="w-4 h-4" /> Agregar otro
                </button>
              )}
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <select value={cfg.time} onChange={(e) => set({ time: e.target.value })} aria-label="Hora" className={field}>
                  {SUMMARY_TIMES.map((t) => (
                    <option key={t} value={t}>
                      {hour(t)}
                    </option>
                  ))}
                </select>
                <select value={cfg.timezone} onChange={(e) => set({ timezone: e.target.value })} aria-label="Zona horaria" className={field}>
                  {TIMEZONES.map((t) => (
                    <option key={t.id} value={t.id}>
                      Hora de {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[13px] text-slate-500">{tellsYesterday(cfg.time) ? 'A esa hora te cuenta el día anterior completo.' : 'A esa hora te cuenta lo que va del día.'}</p>
            </div>

            {data.connected && data.template !== 'APPROVED' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2 text-[13px] text-amber-900">
                {data.template === 'NONE' ? (
                  <>
                    <p>Para que llegue todos los días, Meta debe aprobar la plantilla del mensaje.</p>
                    <button type="button" onClick={createTemplate} disabled={busy !== null} className={secondary}>
                      {busy === 'template' && <Loader2 className="w-4 h-4 animate-spin" />} Crear plantilla
                    </button>
                  </>
                ) : data.template === 'PENDING' ? (
                  <p>Meta está revisando la plantilla. Mientras tanto, solo te llega si le escribiste al WhatsApp de la tienda en las últimas 24 horas.</p>
                ) : data.template === null ? (
                  <p>No se pudo consultar en Meta el estado de la plantilla. Revísalo en Plantillas (resumen_diario).</p>
                ) : (
                  <p>Meta no tiene activa la plantilla resumen_diario. Revisa el motivo en Plantillas.</p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => save(cfg)} disabled={busy !== null || !dirty} className="h-10 px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50">
                {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Guardar
              </button>
              <button type="button" onClick={test} disabled={busy !== null || dirty || !data.connected || !data.settings.phones.length} className={secondary}>
                {busy === 'test' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Enviar uno ahora
              </button>
            </div>
            <div role="status">
              {msg && <p className={`text-[13px] ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p>}
              {!msg && last && (
                <p className={`text-[13px] ${last.results.every((r) => r.ok) ? 'text-slate-500' : 'text-red-600'}`}>
                  Último envío: {new Date(last.at).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                  {last.results
                    .filter((r) => !r.ok)
                    .map((r) => ` · +${r.phone}: ${r.error}`)
                    .join('')}
                </p>
              )}
            </div>
          </ManagerFields>

          <div className="space-y-2 min-w-0">
            <p className="text-[13px] font-medium text-slate-700">Así te llegaría ahora</p>
            <div className="rounded-xl bg-[#efeae2] p-4">
              <p className="bg-white rounded-lg rounded-tl-none px-3 py-2 text-[14px] text-slate-900 whitespace-pre-wrap break-words shadow-sm max-w-md">{data.preview}</p>
            </div>
            <p className="text-[13px] text-slate-500">Lo pendiente cuenta los pedidos de los últimos 30 días.</p>
          </div>
        </div>
      )}
    </section>
  );
}
