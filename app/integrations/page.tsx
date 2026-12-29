'use client';

import { ManagerFields, ManagersNote } from '@/components/account/ManagersOnly';
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import WhatsAppReady from '@/components/integrations/WhatsAppReady';
import WhatsAppProfile from '@/components/integrations/WhatsAppProfile';
import DropiConnection from '@/components/integrations/DropiConnection';
import ShopifyCarts from '@/components/integrations/ShopifyCarts';
import ShopifyOrders from '@/components/integrations/ShopifyOrders';
import HokoConnection from '@/components/integrations/HokoConnection';
import PregonaConnection from '@/components/integrations/PregonaConnection';
import LogiGhoConnection from '@/components/integrations/LogiGhoConnection';
import McpConnection from '@/components/integrations/McpConnection';
import ChatApi from '@/components/integrations/ChatApi';
import PhoneCallsCard from '@/components/integrations/PhoneCallsCard';
import { AiIncluded, KeyConnection, MetaAdsConnection, VapiConnection, WhatsAppConnection, loadIntegrations, type IntegrationsInfo } from '@/components/integrations/Connections';
import Sidebar from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import LandingWizardModal from '@/components/landings/LandingWizardModal';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import BrandLogo from '@/components/integrations/BrandLogo';
import IntegrationsHome, { MODULES, moduleOf } from '@/components/integrations/IntegrationsHome';
import {
  ArrowLeft,
  BookOpen,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Key,
  ShieldCheck,
  ExternalLink,
  MessageSquare,
  PhoneCall,
  BarChart3,
  Truck,
  Globe,
  Lock,
  Eye,
  EyeOff,
  RefreshCw,
  Sparkles,
} from 'lucide-react';



interface WaStatus {
  sending: boolean;
  confirmTemplate: boolean;
  webhook: boolean;
  cron?: boolean;
  missing: string[];
}

interface WaNumber {
  display_phone_number?: string;
  verified_name?: string;
  name_status?: string;
  quality_rating?: string;
}

const NAME_STATUS: Record<string, string> = {
  APPROVED: 'Aprobado',
  AVAILABLE_WITHOUT_REVIEW: 'Disponible',
  PENDING_REVIEW: 'En revisión',
  DECLINED: 'Rechazado',
  EXPIRED: 'Vencido',
  NONE: 'Sin nombre',
  NON_EXISTS: 'Sin enviar a revisión',
};
const QUALITY: Record<string, string> = { GREEN: 'Alta', YELLOW: 'Media', RED: 'Baja', UNKNOWN: 'Sin datos' };

interface WebhookHealth {
  lastOkAt?: string;
  lastMessages?: number;
  lastStatuses?: number;
  lastInvalidAt?: string;
  lastErrorAt?: string;
  lastError?: string;
}

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'hace menos de un minuto';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
};
const newer = (a?: string, b?: string) => Boolean(a && (!b || new Date(a) > new Date(b)));

// Tells whether Meta's notices (button taps, replies) reach the panel, and why not.
function WebhookStatus({ h }: { h: WebhookHealth | null }) {
  const box = 'text-xs rounded-lg p-2.5';
  if (!h || (!h.lastOkAt && !h.lastInvalidAt)) {
    return (
      <p className={`${box} text-amber-800 bg-amber-50`}>
        Todavía no ha llegado ningún aviso de Meta. Revisa en Meta → Webhooks que la URL esté guardada y verificada, que el campo <strong>messages</strong> esté
        suscrito y que la app esté publicada.
      </p>
    );
  }
  if (newer(h.lastInvalidAt, h.lastOkAt)) {
    return (
      <p className={`${box} text-red-700 bg-red-50`}>
        Meta envía avisos ({ago(h.lastInvalidAt!)}) pero se rechazan porque la firma no coincide. Pon en <strong>WHATSAPP_APP_SECRET</strong> la clave secreta de
        la <strong>misma app</strong> donde configuraste el webhook (Configuración de la app → Básica) y vuelve a desplegar.
      </p>
    );
  }
  if (h.lastError && h.lastErrorAt && !newer(h.lastOkAt, h.lastErrorAt)) {
    const missingTables = !/foreign key/i.test(h.lastError) && /does not exist|schema cache|could not find the table|no table/i.test(h.lastError);
    return (
      <p className={`${box} text-red-700 bg-red-50`}>
        El aviso llegó {ago(h.lastErrorAt)} pero falló al procesarse: {h.lastError}
        {missingTables && (
          <>
            {' '}
            → Ejecuta <strong>supabase/migrations/002_whatsapp.sql</strong> en Supabase (SQL Editor).
          </>
        )}
      </p>
    );
  }
  return (
    <p className={`${box} text-emerald-700 bg-emerald-50`}>
      Último aviso de Meta recibido {ago(h.lastOkAt!)} ({h.lastMessages || 0} mensajes, {h.lastStatuses || 0} estados). El webhook funciona.
    </p>
  );
}

// Number details from Meta and test messages (only once the token and number ID are set).
function WhatsAppTester() {
  const [num, setNum] = useState<WaNumber | null | undefined>(undefined);
  const [numError, setNumError] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [health, setHealth] = useState<WebhookHealth | null>(null);

  const load = () =>
    fetch('/api/whatsapp/test', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        setNum(d.number || null);
        setNumError(d.error || null);
        setHealth(d.webhook || null);
      })
      .catch(() => setNumError('No se pudo consultar a Meta.'));

  useEffect(() => {
    load();
  }, []);

  const send = async (kind: 'hello' | 'confirm') => {
    setBusy(kind);
    setMsg(null);
    try {
      const res = await fetch('/api/whatsapp/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, kind }) });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      setMsg({
        ok: true,
        text: d.note || (kind === 'hello' ? 'Enviado. Debe llegarte "Hello World" en unos segundos.' : 'Enviado. Toca un botón del mensaje: si el webhook funciona, recibirás una respuesta automática.'),
      });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
      <p className="text-xs font-semibold text-slate-700">Número conectado</p>
      {num === undefined && !numError ? (
        <p className="text-xs text-slate-400">Consultando a Meta…</p>
      ) : numError ? (
        <p className="text-xs text-red-600 bg-red-50 rounded-lg p-2.5">Meta respondió: {numError}. Revisa WHATSAPP_TOKEN y WHATSAPP_PHONE_NUMBER_ID.</p>
      ) : num ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div><span className="block text-slate-400">Número</span><span className="font-semibold text-slate-800">{num.display_phone_number || '—'}</span></div>
          <div><span className="block text-slate-400">Nombre visible</span><span className="font-semibold text-slate-800">{num.verified_name || '—'}</span></div>
          <div><span className="block text-slate-400">Estado del nombre</span><span className="font-semibold text-slate-800">{NAME_STATUS[num.name_status || ''] || num.name_status || '—'}</span></div>
          <div><span className="block text-slate-400">Calidad</span><span className="font-semibold text-slate-800">{QUALITY[num.quality_rating || ''] || num.quality_rating || '—'}</span></div>
        </div>
      ) : null}
      <p className="text-xs font-semibold text-slate-700 pt-1">Enviar mensaje de prueba a tu celular</p>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="+57 300 123 4567"
          className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-800 focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-400"
        />
        <button onClick={() => send('hello')} disabled={!!busy || phone.replace(/\D/g, '').length < 10} className="px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-40">
          {busy === 'hello' ? 'Enviando…' : '1. Probar conexión'}
        </button>
        <button onClick={() => send('confirm')} disabled={!!busy || phone.replace(/\D/g, '').length < 10} className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-40">
          {busy === 'confirm' ? 'Enviando…' : '2. Probar mi plantilla'}
        </button>
      </div>
      <p className="text-[11px] text-slate-500">
        &quot;Probar conexión&quot; envía la plantilla hello_world de Meta. &quot;Probar mi plantilla&quot; envía tu plantilla de confirmación con datos de ejemplo; no cambia ningún pedido.
      </p>
      {msg && <p className={`text-xs rounded-lg p-2.5 ${msg.ok ? 'text-emerald-700 bg-emerald-50' : 'text-red-600 bg-red-50'}`}>{msg.text}</p>}

      <div className="flex items-center justify-between pt-1">
        <p className="text-xs font-semibold text-slate-700">Avisos de Meta (webhook)</p>
        <button onClick={load} className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-2">
          Actualizar
        </button>
      </div>
      <WebhookStatus h={health} />
    </div>
  );
}

type WaMode = 'customer_first' | 'template';

interface SchedulerInfo {
  lastRunAt?: string;
  lastSource?: 'cron' | 'visita' | 'panel';
  lastCronAt?: string;
  lastDeniedAt?: string;
  lastWa?: { at: string; sent: number; failed: number; error?: string };
  lastError?: { at: string; error: string };
  cronSecret: boolean;
  baseUrl: string;
  sql: string | null;
}

const SOURCE: Record<string, string> = { cron: 'la tarea programada', visita: 'una visita a una landing', panel: 'el panel' };

// Status of the automatic check (every 5 min) and the SQL to schedule it in Supabase.
function SchedulerSetup() {
  const [info, setInfo] = useState<SchedulerInfo | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [copied, setCopied] = useState(false);
  const load = () =>
    fetch('/api/scheduler', { cache: 'no-store' })
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => setInfo(null));
  useEffect(() => {
    load();
  }, []);
  if (!info) return null;
  const cronWorks = Boolean(info.lastCronAt && Date.now() - new Date(info.lastCronAt).getTime() < 15 * 60 * 1000);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.sql || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setShowSql(true);
    }
  };
  return (
    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">Revisión automática (cada 5 min)</p>
        <button onClick={load} className="text-[11px] font-semibold text-slate-600 underline underline-offset-2">
          Actualizar
        </button>
      </div>
      {cronWorks ? (
        <p className="text-[11px] text-emerald-700">✓ La tarea programada funciona. Última revisión {ago(info.lastCronAt!)}.</p>
      ) : (
        <p className="text-[11px] text-amber-800">
          La tarea programada aún no está activa.
          {info.lastRunAt ? ` Mientras tanto se revisa con las visitas y el panel (última vez ${ago(info.lastRunAt)}, por ${SOURCE[info.lastSource || ''] || 'el sistema'}).` : ' Mientras tanto se revisa con las visitas y el panel.'}
          {' '}Actívala para que funcione también cuando no hay movimiento:
        </p>
      )}
      {!cronWorks && info.cronSecret && info.lastDeniedAt && (!info.lastCronAt || info.lastDeniedAt > info.lastCronAt) && (
        <p className="text-[11px] text-red-600">
          Supabase sí está llamando ({ago(info.lastDeniedAt)}), pero con una clave que no coincide con CRON_SECRET (¿la cambiaste después de copiar el código?). Copia el código otra
          vez y ejecútalo en Supabase: reemplaza la tarea anterior.
        </p>
      )}
      {info.lastWa && (
        <p className={`text-[11px] ${info.lastWa.failed ? 'text-red-600' : 'text-slate-600'}`}>
          Últimas plantillas de respaldo ({ago(info.lastWa.at)}): {info.lastWa.sent} enviada(s)
          {info.lastWa.failed ? `, ${info.lastWa.failed} con error${info.lastWa.error ? `: ${info.lastWa.error}` : ''}` : ''}.
        </p>
      )}
      {info.lastError && (!info.lastRunAt || info.lastError.at >= info.lastRunAt) && (
        <p className="text-[11px] text-red-600">Error en la última revisión: {info.lastError.error}</p>
      )}
      {!cronWorks && !info.cronSecret && (
        <p className="text-[11px] text-slate-700">
          1. En Vercel agrega la variable <strong>CRON_SECRET</strong> con un texto que inventes (sin espacios) y haz <strong>Redeploy</strong>. Luego vuelve aquí: aparecerá el
          código para Supabase.
        </p>
      )}
      {!cronWorks && info.cronSecret && info.sql && (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-700">
            Copia este código y pégalo en <strong>Supabase → SQL Editor → New query → Run</strong>. Solo se hace una vez. Contiene tu CRON_SECRET: no lo compartas.
          </p>
          <div className="flex gap-2">
            <button onClick={copy} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold">
              {copied ? '¡Copiado!' : 'Copiar código SQL'}
            </button>
            <button onClick={() => setShowSql((v) => !v)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700">
              {showSql ? 'Ocultar' : 'Ver código'}
            </button>
          </div>
          {showSql && (
            <textarea readOnly value={info.sql} className="w-full h-48 text-[11px] font-mono bg-white border border-slate-200 rounded-lg p-2 text-slate-700" />
          )}
          <p className="text-[11px] text-slate-500">Después de 5–10 minutos pulsa Actualizar: debe decir que la tarea programada funciona.</p>
        </div>
      )}
    </div>
  );
}

// How orders get confirmed: the customer writes first from the landing, or an automatic template.
function WhatsAppModePicker({
  mode,
  fallback,
  cron,
  templateReady,
  onChange,
}: {
  mode: WaMode | null;
  fallback: number;
  cron: boolean;
  templateReady: boolean;
  onChange: (m: WaMode, fallback: number) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (m: WaMode, fb: number) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/whatsapp/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: m, fallbackMinutes: fb }) });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      onChange(d.mode, d.fallbackMinutes);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };
  const choose = (m: WaMode) => m !== mode && save(m, fallback);
  const option = (m: WaMode, title: string, text: React.ReactNode) => (
    <label className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition ${mode === m ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-200 hover:bg-slate-50'}`}>
      <input type="radio" name="wa-mode" className="mt-0.5" checked={mode === m} disabled={saving || mode === null} onChange={() => choose(m)} />
      <span>
        <span className="block text-xs font-semibold text-slate-900">{title}</span>
        <span className="block text-[11px] text-slate-500 mt-0.5 leading-relaxed">{text}</span>
      </span>
    </label>
  );
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
      <p className="text-xs font-semibold text-slate-700">Cómo se confirman los pedidos</p>
      {option(
        'customer_first',
        'El cliente me escribe desde la landing (gratis)',
        <>
          Al terminar el pedido, la landing lo lleva a WhatsApp con el mensaje ya escrito. Cuando lo envía, el pedido pasa a Confirmado y se le responde solo.
          No usa plantilla. <strong>Pon este número de la API en el campo WhatsApp de cada landing.</strong>
        </>,
      )}
      {mode === 'customer_first' && (
        <div className="ml-7 space-y-1.5">
          <label className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
            Si el cliente no escribe en
            <select
              value={fallback}
              disabled={saving}
              onChange={(e) => save('customer_first', Number(e.target.value))}
              className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white"
            >
              <option value={0}>— no enviar nada —</option>
              <option value={10}>10 minutos</option>
              <option value={15}>15 minutos</option>
              <option value={30}>30 minutos</option>
              <option value={60}>1 hora</option>
              <option value={120}>2 horas</option>
            </select>
            {fallback > 0 && 'le envío la plantilla con los botones.'}
          </label>
          {fallback > 0 && !templateReady && (
            <p className="text-[11px] text-amber-700">Falta la plantilla aprobada (WHATSAPP_CONFIRM_TEMPLATE) para poder enviarla.</p>
          )}
          {fallback > 0 && <SchedulerSetup />}
        </div>
      )}
      {option(
        'template',
        'Enviar la plantilla con botones a cada pedido',
        'Tu número le escribe al cliente apenas hace el pedido, con los botones Confirmar pedido / Cancelar. Funciona aunque el cliente no escriba, pero cada plantilla tiene un costo pequeño.',
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

// WhatsApp card: real status from the server; credentials live in env vars, never in the browser.
function WhatsAppCard({ status, integ, onChanged }: { status: WaStatus | null | undefined; integ: IntegrationsInfo | null; onChanged: () => void }) {
  const [mode, setMode] = useState<WaMode | null>(null);
  const [fallback, setFallback] = useState(0);
  useEffect(() => {
    fetch('/api/whatsapp/settings', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        setMode(d.mode === 'customer_first' ? 'customer_first' : 'template');
        setFallback(Number(d.fallbackMinutes) || 0);
      })
      .catch(() => setMode('template'));
  }, []);
  // The template is only required when it is sent automatically.
  const ready = status && status.sending && status.webhook && (mode === 'customer_first' || status.confirmTemplate);
  const partial = status && !ready && status.sending;
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col space-y-4 md:col-span-2">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900">WhatsApp Business Cloud API (Oficial)</h3>
            <span className="text-[11px] text-slate-400">Confirmación de pedidos y bandeja de Mensajes</span>
          </div>
        </div>
        {status === undefined ? (
          <span className="text-[11px] text-slate-400">Comprobando…</span>
        ) : status === null ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">No se pudo comprobar</span>
        ) : ready ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Configurado
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
            <Key className="w-3 h-3 text-amber-600" /> {partial ? 'Configuración incompleta' : 'No configurado'}
          </span>
        )}
      </div>

      <p className="text-xs text-slate-600 leading-relaxed">
        Envía una plantilla de confirmación a cada pedido nuevo, recibe las respuestas en Mensajes y actualiza el pedido a
        &quot;Confirmado&quot; o &quot;Cancelado&quot; cuando el cliente toca un botón. Cada tienda conecta su propio número.
      </p>

      {integ ? <WhatsAppConnection info={integ} onChanged={onChanged} /> : <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}
      {integ?.whatsapp.connected && !integ.whatsapp.coexist?.disconnected && <WhatsAppReady key={integ.whatsapp.phoneNumberId} canManage={integ.canManage} onChanged={onChanged} />}
      {integ?.whatsapp.connected && <WhatsAppProfile />}
      {integ?.whatsapp.connected && (
        <a href="/plantillas" className="rounded-xl border border-slate-200 px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 transition">
          <span>
            <span className="block text-[13px] font-semibold text-slate-900">Plantillas y límites de mensajes</span>
            <span className="block text-[11px] text-slate-500">Crea y revisa tus plantillas por tipo, y mira cuántos clientes nuevos puedes contactar al día.</span>
          </span>
          <span className="text-xs font-semibold text-brand-navy whitespace-nowrap">Abrir →</span>
        </a>
      )}

      {status?.sending && (
        <ManagerFields className="space-y-2">
          <ManagersNote />
          <WhatsAppModePicker
            mode={mode}
            fallback={fallback}
            cron={Boolean(status.cron)}
            templateReady={Boolean(status.confirmTemplate)}
            onChange={(m, fb) => {
              setMode(m);
              setFallback(fb);
            }}
          />
        </ManagerFields>
      )}
      {status?.sending && <WhatsAppTester />}

      <div className="pt-3 border-t border-slate-100">
        <a
          href="https://developers.facebook.com/docs/whatsapp/cloud-api"
          target="_blank"
          rel="noreferrer"
          className="text-xs font-semibold text-brand-navy hover:underline inline-flex items-center gap-1"
        >
          <span>Ver documentación de Meta</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}

interface VapiStatus {
  ready: boolean;
  webhookSecret: boolean;
  cron: boolean;
  missing: string[];
}

// Vapi card: real status; settings and history live in Llamadas IA.
function VapiCard({ status, integ, onChanged }: { status: VapiStatus | null | undefined; integ: IntegrationsInfo | null; onChanged: () => void }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900">Vapi AI (llamadas de confirmación)</h3>
            <span className="text-[11px] text-slate-400">Agente de voz con IA</span>
          </div>
        </div>
        {status === undefined ? (
          <span className="text-[11px] text-slate-400">Comprobando…</span>
        ) : status?.ready ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Configurado
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
            <Key className="w-3 h-3 text-amber-600" /> No configurado
          </span>
        )}
      </div>
      <p className="text-xs text-slate-600 leading-relaxed">
        Llama a cada cliente, confirma producto, total y dirección, y actualiza el pedido a Confirmado, Cancelado o Por revisar. Reintenta si no contesta, dentro
        de tu horario.
      </p>
      <div className="pt-2 border-t border-slate-100">{integ ? <VapiConnection info={integ} onChanged={onChanged} /> : <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}</div>
      {status?.ready && !status.cron && (
        <p className="text-[11px] text-amber-700">Para reintentos y llamadas fuera de horario activa la revisión automática (CRON_SECRET), como en la tarjeta de WhatsApp.</p>
      )}
      <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
        <a href="https://docs.vapi.ai" target="_blank" rel="noreferrer" className="text-xs font-semibold text-brand-navy hover:underline inline-flex items-center gap-1">
          <span>Documentación de Vapi</span>
          <ExternalLink className="w-3 h-3" />
        </a>
        <a href="/voice-ai" className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition">
          Abrir Llamadas IA
        </a>
      </div>
    </div>
  );
}

export default function IntegrationsPage() {
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar onOpenWizard={() => setIsWizardOpen(true)} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header onOpenWizard={() => setIsWizardOpen(true)} title="Integraciones" />
        <main className="px-4 sm:px-6 lg:px-8 py-6 lg:py-8 max-w-[1280px] mx-auto w-full">
          <Suspense fallback={null}>
            <Integrations />
          </Suspense>
        </main>
      </div>
      <LandingWizardModal isOpen={isWizardOpen} onClose={() => setIsWizardOpen(false)} />
    </div>
  );
}

// /integrations: every connection. /integrations?tab=dropi: only that one.
function Integrations() {
  const params = useSearchParams();
  // Back from Facebook (?ads=…): the notice is in the Meta Ads card.
  const open = params.has('ads') ? 'meta' : moduleOf(params.get('tab'));
  const isNew = params.has('nueva');
  const [vapiStatus, setVapiStatus] = useState<VapiStatus | null | undefined>(undefined);
  const [waStatus, setWaStatus] = useState<WaStatus | null | undefined>(undefined);
  const [integ, setInteg] = useState<IntegrationsInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    fetch('/api/status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        setWaStatus(d.whatsapp || null);
        setVapiStatus(d.vapi || null);
      })
      .catch(() => {
        setWaStatus(null);
        setVapiStatus(null);
      });
    loadIntegrations().then((d) => {
      if (d) setInteg(d);
      setFailed(!d);
    });
  }, []);
  // Also on the way back to the list: what was just connected shows as connected.
  useEffect(() => {
    reload();
    window.scrollTo(0, 0);
  }, [reload, open]);

  if (!integ)
    return failed ? (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
        No pudimos cargar tus conexiones.{' '}
        <button type="button" onClick={reload} className="font-semibold text-brand-navy underline">
          Intentar de nuevo
        </button>
      </div>
    ) : (
      <div className="py-16 flex justify-center" role="status" aria-label="Cargando">
        <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
      </div>
    );

  if (!open)
    return (
      <div className="space-y-6">
        {isNew && (
          <div className="rounded-2xl border border-sky-200 bg-sky-50 px-5 py-4 text-sm text-sky-900">
            <p className="font-semibold">Tienda creada. Conecta lo que le pertenece a esta tienda:</p>
            <ol className="mt-1 list-decimal pl-5 space-y-0.5 text-[13px]">
              <li>
                <b>WhatsApp:</b> su número. Si es del mismo portafolio que otra de tus tiendas, usa “Usar un número del mismo portafolio”.
              </li>
              <li>
                <b>Meta Ads:</b> sus cuentas publicitarias (solo las de este producto).
              </li>
              <li>
                Luego, en <b>Automatizaciones</b>, la información del negocio para el asistente, y crea sus landings.
              </li>
            </ol>
          </div>
        )}
        <IntegrationsHome info={integ} />
      </div>
    );

  const m = MODULES[open];
  return (
    <div className="max-w-4xl space-y-5">
      <Link href="/integrations" className="inline-flex items-center gap-1.5 min-h-10 text-[13px] font-semibold text-slate-600 hover:text-slate-900">
        <ArrowLeft className="w-4 h-4" /> Todas las integraciones
      </Link>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <BrandLogo brand={open} className="w-14 h-14" />
        <h1 className="flex-1 min-w-[12rem] text-[20px] font-semibold text-slate-900">{m.name}</h1>
        {m.guide && (
          <Link href={`/integrations/guia#${m.guide}`} className="inline-flex items-center gap-1.5 min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-800 hover:border-slate-300">
            <BookOpen className="w-4 h-4" /> Ver cómo se conecta
          </Link>
        )}
      </div>
      {open === 'whatsapp' && <WhatsAppCard status={waStatus} integ={integ} onChanged={reload} />}
      {open === 'ia' && <AiIncluded state={integ.anthropic} />}
      {open === 'mcp' && <McpConnection />}
      {open === 'api' && <ChatApi />}
      {open === 'meta' && <MetaAdsConnection info={integ} onChanged={reload} />}
      {/* Store-wide tokens from before /pixeles: shown only while connected. */}
      {open === 'meta' && integ.capi.connected && (
                <KeyConnection
                  kind="capi"
                  title="Meta: token general de conversiones"
                  description="Lo usan los píxeles escritos dentro de una landing y los que trajiste a Píxeles sin token propio. Para un píxel nuevo, pon su token en Píxeles."
                  placeholder="Token de acceso de la API de conversiones"
                  docs={{ label: 'Events Manager → tu píxel → Configuración', href: 'https://business.facebook.com/events_manager2' }}
                  state={integ.capi}
                  canManage={integ.canManage}
                  onChanged={reload}
                  extra={{ placeholder: 'Código de prueba (opcional)', field: 'testCode' }}
                />
              )}
      {open === 'tiktok' && (
                <KeyConnection
                  kind="tiktok"
                  title="TikTok: token general de eventos"
                  description="Lo usan los píxeles escritos dentro de una landing y los que trajiste a Píxeles sin token propio. Para un píxel nuevo, pon su token en Píxeles."
                  placeholder="Token de la API de eventos de TikTok"
                  docs={{ label: 'TikTok Ads Manager → Herramientas → Eventos', href: 'https://ads.tiktok.com/i18n/events_manager' }}
                  state={integ.tiktok || { connected: false }}
                  canManage={integ.canManage}
                  onChanged={reload}
                  extra={{ placeholder: 'Código de prueba (opcional)', field: 'testCode' }}
                />
              )}
      {open === 'dropi' && <DropiConnection />}
      {open === 'hoko' && <HokoConnection />}
      {open === 'pregona' && <PregonaConnection />}
      {open === 'logigho' && <LogiGhoConnection />}
      {open === 'shopify' && <ShopifyOrders />}
      {open === 'shopify' && <ShopifyCarts />}
      {open === 'vapi' && <VapiCard status={vapiStatus} integ={integ} onChanged={reload} />}
      {open === 'celular' && <PhoneCallsCard />}
    </div>
  );
}
