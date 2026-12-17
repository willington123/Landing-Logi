'use client';

// Integraciones → Shopify · pedidos: bring each new Shopify order to Pedidos and confirm it by WhatsApp with the
// template the store chooses. Uses the same webhook address and signing key as the abandoned carts card.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Loader2, PackageCheck } from 'lucide-react';

interface Settings {
  hasSecret: boolean;
  importOrders: boolean;
  onlyCod: boolean;
  confirmOrders: boolean;
  confirmTemplate: { name: string; lang: string } | null;
}
interface Tpl {
  name: string;
  language: string;
  status: string;
  components?: { type: string; text?: string; format?: string; buttons?: { type: string; text: string }[] }[];
}

async function call<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json' } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}

const bodyOf = (t: Tpl) => t.components?.find((c) => c.type === 'BODY')?.text || '';
const buttonsOf = (t: Tpl) => (t.components?.find((c) => c.type === 'BUTTONS')?.buttons || []).filter((b) => b.type === 'QUICK_REPLY').map((b) => b.text);
const usable = (t: Tpl) => t.status === 'APPROVED' && !t.components?.some((c) => c.type === 'HEADER' && c.format && c.format !== 'TEXT');

function Toggle({ on, onChange, disabled, label, help }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string; help?: string }) {
  return (
    <label className={`flex items-start gap-3 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`mt-0.5 shrink-0 w-9 h-5 rounded-full relative transition ${on ? 'bg-[#5E8E3E]' : 'bg-slate-300'}`}
      >
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
      <span>
        <span className="block text-[13px] font-medium text-slate-900">{label}</span>
        {help && <span className="block text-[12px] text-slate-500">{help}</span>}
      </span>
    </label>
  );
}

export default function ShopifyOrders() {
  const [s, setS] = useState<Settings | null>(null);
  const [url, setUrl] = useState('');
  const [tpls, setTpls] = useState<Tpl[] | null>(null);
  const [defaultTpl, setDefaultTpl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    try {
      const d = await call<{ settings: Settings; webhookUrl: string }>('/api/shopify');
      setS(d.settings);
      setUrl(d.webhookUrl);
    } catch (e: any) {
      setError(e.message);
    }
  };
  useEffect(() => {
    load();
    call<{ templates: Tpl[]; confirmTemplate: string | null }>('/api/integrations/whatsapp/templates')
      .then((d) => {
        setTpls(d.templates.filter(usable));
        setDefaultTpl(d.confirmTemplate);
      })
      .catch(() => setTpls([]));
  }, []);

  const save = async (patch: Partial<Settings>) => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await call('/api/shopify', { method: 'PUT', body: JSON.stringify(patch) });
      await load();
      setSaved(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!s) return <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">{error ? <p className="text-sm text-red-600">{error}</p> : <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}</div>;

  const chosen = s.confirmTemplate ? `${s.confirmTemplate.name}|${s.confirmTemplate.lang}` : '';
  const shownTpl = tpls?.find((t) => (s.confirmTemplate ? t.name === s.confirmTemplate.name && t.language === s.confirmTemplate.lang : t.name === defaultTpl));
  const btns = shownTpl ? buttonsOf(shownTpl) : [];

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <PackageCheck className="w-4 h-4 text-[#5E8E3E]" /> Shopify · pedidos
          </h3>
          <p className="text-sm text-slate-500 mt-1">
            Cada pedido nuevo de tu tienda Shopify llega a <b>Pedidos</b> como «Por confirmar» y Konnexa le manda al cliente el mensaje de confirmación por WhatsApp con la plantilla que elijas.
          </p>
        </div>
        <span className={`shrink-0 text-[12px] font-semibold rounded-full px-2 py-0.5 ${s.importOrders ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{s.importOrders ? 'Activo' : 'Apagado'}</span>
      </div>

      <ol className="text-[13px] text-slate-700 space-y-2 list-decimal pl-5">
        <li>
          En Shopify: <b>Configuración → Notificaciones → Webhooks → Crear webhook</b> con el evento <b>Creación de pedido</b> (Order creation), formato JSON y esta URL (la misma de carritos):
          <button
            type="button"
            onClick={() => (navigator.clipboard.writeText(url).catch(() => {}), setCopied(true), setTimeout(() => setCopied(false), 1500))}
            className="mt-1 flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left font-mono text-[12px] break-all hover:bg-slate-100"
          >
            <span className="flex-1">{url}</span>
            {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <Copy className="w-4 h-4 text-slate-400 shrink-0" />}
          </button>
        </li>
        <li>
          {s.hasSecret ? (
            <span>
              Clave de firma de Shopify <b className="text-emerald-700">guardada ✓</b> (es la misma de la tarjeta de carritos).
            </span>
          ) : (
            <span className="text-amber-800">Pega la clave de firma de los webhooks en la tarjeta «Shopify · carritos abandonados» (paso 2).</span>
          )}
        </li>
      </ol>

      <div className="rounded-xl border border-slate-200 p-4 space-y-3">
        <Toggle on={s.importOrders} disabled={busy || !s.hasSecret} onChange={(v) => save({ importOrders: v })} label="Traer los pedidos de Shopify a Konnexa" help="Llegan con número SH-1042 (el mismo número de Shopify) y el producto, total, ciudad y dirección del pedido." />
        <Toggle on={s.onlyCod} disabled={busy || !s.importOrders} onChange={(v) => save({ onlyCod: v })} label="Solo pedidos contraentrega" help="No trae los pedidos que el cliente ya pagó en línea (esos no hay que confirmarlos)." />
        <Toggle on={s.confirmOrders} disabled={busy || !s.importOrders} onChange={(v) => save({ confirmOrders: v })} label="Enviar el mensaje de confirmación por WhatsApp" help="Apenas llega el pedido." />

        {s.importOrders && s.confirmOrders && (
          <div className="pl-12 space-y-2">
            <label className="block">
              <span className="block text-[12px] font-semibold text-slate-700 mb-1">Plantilla que se envía</span>
              <select
                value={chosen}
                disabled={busy || tpls === null}
                onChange={(e) => {
                  const [name, lang] = e.target.value.split('|');
                  save({ confirmTemplate: name ? { name, lang } : null });
                }}
                className="w-full sm:max-w-md h-9 rounded-lg border border-slate-200 bg-white px-2 text-[13px]"
              >
                <option value="">{defaultTpl ? `La de confirmar pedidos (${defaultTpl})` : 'La de confirmar pedidos (no tienes una elegida)'}</option>
                {(tpls || []).map((t) => (
                  <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>
                    {t.name} ({t.language})
                  </option>
                ))}
              </select>
            </label>
            {tpls && tpls.length === 0 && <p className="text-[12px] text-amber-700">No tienes plantillas aprobadas. Créalas en Plantillas → Nueva plantilla.</p>}
            {shownTpl && (
              <div className="rounded-lg bg-[#efeae2] p-2.5 max-w-md">
                <div className="bg-white rounded-md shadow-sm overflow-hidden">
                  <p className="px-3 py-2 text-[12.5px] text-slate-800 whitespace-pre-wrap">{bodyOf(shownTpl)}</p>
                  {btns.length > 0 && (
                    <div className="border-t border-slate-100 divide-y divide-slate-100">
                      {btns.map((b, i) => (
                        <p key={i} className="text-center text-[12.5px] text-sky-600 font-medium py-1">
                          {b}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
            <p className="text-[12px] text-slate-500">
              Los datos se llenan solos: «Hola {'{{1}}'}» con el nombre, «de {'{{n}}'}» con el producto, «por {'{{n}}'}» con el total y «en {'{{n}}'}» con la ciudad.
              {btns.length > 0 ? (
                <>
                  {' '}
                  El <b>primer botón</b> ({btns[0]}) confirma el pedido{btns[1] ? (
                    <>
                      {' '}
                      y el <b>segundo</b> ({btns[1]}) lo cancela
                    </>
                  ) : null}
                  .
                </>
              ) : shownTpl ? (
                ' Esta plantilla no tiene botones: el cliente confirma respondiendo en el chat.'
              ) : null}
            </p>
          </div>
        )}
        <div className="flex items-center gap-2 min-h-[18px]">
          {busy && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
          {saved && !busy && <span className="text-[12px] text-emerald-700">Guardado</span>}
          {error && <span className="text-[12px] text-red-600">{error}</span>}
        </div>
      </div>
      <p className="text-[12px] text-slate-500">Para revisar que llegan, mira «Avisos recibidos de Shopify» en la tarjeta de carritos: cada pedido dice si se trajo y si se envió la confirmación.</p>
    </div>
  );
}
