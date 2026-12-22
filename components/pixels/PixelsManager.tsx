'use client';

// /pixeles: the store's advertising pixels in one list. "Agregar píxel" → platform → ID and token → landings.
import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, CheckCircle2, Copy, ExternalLink, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { ConversionsCard, loadIntegrations, type IntegrationsInfo } from '@/components/integrations/Connections';
import { landingLink, storeDomain } from '@/components/account/DomainsCard';
import { isCloud, pullFromCloud, pushSettings } from '@/lib/cloud';
import { logiStore } from '@/lib/store';
import { PLATFORM_NAME, PIXEL_ID_HELP, adLink, cleanPixelId, validPixelId, type PixelPlatform, type PixelRow, type PublicPixel } from '@/lib/pixels';
import { PlatformLogo, pixelsApi, type PixelsData } from './shared';

const input = 'w-full h-11 text-sm bg-white border border-slate-300 rounded-xl px-3.5 outline-none focus:border-brand-navy focus:ring-2 focus:ring-brand-navy/10';
const primary = 'h-11 px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50';
const secondary = 'h-11 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 inline-flex items-center justify-center gap-2 hover:border-slate-300';
const card = 'bg-white rounded-2xl border border-slate-200 shadow-sm';

const WHERE: Record<PixelPlatform, { id: string; idExample: string; token: string; test: string; href: string; link: string }> = {
  meta: {
    id: 'Está en el Administrador de eventos → tu píxel, debajo del nombre.',
    idExample: 'Ej. 1234567890123456',
    token: 'En el Administrador de eventos → tu píxel → Configuración → API de conversiones → Generar token de acceso.',
    test: 'En el Administrador de eventos → tu píxel → Probar eventos, copia el código que empieza por TEST.',
    href: 'https://business.facebook.com/events_manager2',
    link: 'Abrir Administrador de eventos',
  },
  tiktok: {
    id: 'Está en TikTok Ads Manager → Events Manager → tu píxel, junto al nombre.',
    idExample: 'Ej. C4A1B2C3D4E5F6G7H8I9',
    token: 'En Events Manager → tu píxel → Configuración → Events API → Generar token de acceso.',
    test: 'En Events Manager → tu píxel → Test Events, copia el código de prueba.',
    href: 'https://ads.tiktok.com/i18n/events_manager',
    link: 'Abrir TikTok Events Manager',
  },
};

type Form = { id?: string; platform: PixelPlatform | null; pixelId: string; name: string; token: string; all: boolean; landings: string[]; had?: PixelRow };
const EMPTY: Form = { platform: null, pixelId: '', name: '', token: '', all: true, landings: [] };
type Overview = Omit<PixelsData, 'canManage'>;

export default function PixelsManager() {
  const [data, setData] = useState<PixelsData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [info, setInfo] = useState<IntegrationsInfo | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => {
    setLoadError(null);
    pixelsApi('/api/pixels').then(setData).catch((e) => setLoadError(e.message));
  };
  useEffect(() => {
    load();
    loadIntegrations().then(setInfo).catch(() => {});
    storeDomain().catch(() => {});
  }, []);
  // Changes answer with the whole list.
  const apply = (d: Overview) => setData((cur) => ({ ...d, canManage: cur?.canManage ?? true }));
  const run = async (key: string, fn: () => Promise<Overview>, done: string) => {
    setBusy(key);
    setMsg(null);
    try {
      apply(await fn());
      setMsg({ ok: true, text: done });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  if (loadError)
    return (
      <div className={`${card} p-6 text-sm text-slate-700 space-y-3`}>
        <p>No pudimos cargar tus píxeles: {loadError}</p>
        <button type="button" onClick={load} className={secondary}>Reintentar</button>
      </div>
    );
  if (!data) return <Loader2 className="w-6 h-6 animate-spin text-slate-400 mx-auto my-16" />;

  const nameOf = (id: string) => data.landings.find((l) => l.id === id)?.name;
  const where = (p: { landings: 'all' | string[] }) => {
    if (p.landings === 'all') return 'Todas las landings';
    const names = p.landings.map(nameOf).filter(Boolean) as string[];
    if (!names.length) return 'Ninguna landing: las que elegiste ya no existen';
    return names.length > 2 ? `${names.slice(0, 2).join(', ')} y ${names.length - 2} más` : names.join(' y ');
  };

  const remove = async (p: PixelRow) => {
    if (!window.confirm(`¿Eliminar el píxel ${p.name || p.pixelId}? Dejará de funcionar en todas tus landings.`)) return;
    await run(
      p.id,
      async () => {
        const d = await pixelsApi<Overview & { removed: PublicPixel | null }>(`/api/pixels?id=${encodeURIComponent(p.id)}`, 'DELETE');
        // Forget it here too: the default for new landings, and this browser's copy of the landings.
        const st = logiStore.getStoreSettings();
        if (d.removed?.platform === 'meta' && st.metaPixelId === d.removed.pixelId) {
          const next = { ...st, metaPixelId: '' };
          await pushSettings(next).then(() => logiStore.saveStoreSettings(next)).catch(() => {});
        }
        if (await isCloud()) await pullFromCloud().catch(() => {});
        return d;
      },
      'Píxel eliminado.',
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <p className="text-sm text-slate-600 flex-1">Le cuentan a Facebook y a TikTok quién compra en tus landings, para que tus anuncios busquen más compradores.</p>
        {data.canManage && data.pixels.length > 0 && (
          <button type="button" onClick={() => setForm(EMPTY)} className={primary}>
            <Plus className="w-4 h-4" /> Agregar píxel
          </button>
        )}
      </div>
      {!data.canManage && <p className="text-[13px] text-slate-600 bg-slate-100 rounded-xl px-3.5 py-2.5">Solo el dueño o un administrador pueden cambiar los píxeles. Tú puedes verlos.</p>}
      {msg && <p role="status" className={`text-sm rounded-xl px-3.5 py-2.5 ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

      {data.found.map((f) => (
        <div key={f.platform + f.pixelId} className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <PlatformLogo platform={f.platform} />
          <div className="flex-1 min-w-0 text-[13px] text-slate-700">
            <strong className="block text-slate-900">Ya tienes el píxel {f.pixelId} en {f.landings.length === 1 ? 'una landing' : `${f.landings.length} landings`}</strong>
            Sigue funcionando. Tráelo a esta lista para manejarlo desde aquí.
          </div>
          {data.canManage && (
            <button type="button" disabled={Boolean(busy)} className={secondary} onClick={() => run(f.pixelId, () => pixelsApi('/api/pixels', 'PUT', { ...f, name: '', shared: true }), 'Listo: ya puedes manejar ese píxel desde aquí.')}>
              {busy === f.pixelId && <Loader2 className="w-4 h-4 animate-spin" />} Traer a la lista
            </button>
          )}
        </div>
      ))}

      {data.pixels.length === 0 ? (
        <div className={`${card} px-6 py-12 text-center`}>
          <div className="flex justify-center gap-2 mb-4">
            <PlatformLogo platform="meta" />
            <PlatformLogo platform="tiktok" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">Agrega tu primer píxel</h2>
          <p className="text-sm text-slate-600 mt-1 mb-5">Elige la plataforma, pega el ID y listo. Funciona en todas tus landings o solo en las que elijas.</p>
          {data.canManage && (
            <button type="button" onClick={() => setForm(EMPTY)} className={primary}>
              <Plus className="w-4 h-4" /> Agregar píxel
            </button>
          )}
        </div>
      ) : (
        <ul className={`${card} divide-y divide-slate-100`}>
          {data.pixels.map((p) => (
            <li key={p.id} className="p-4 sm:p-5">
              <div className="flex items-start gap-3.5">
                <PlatformLogo platform={p.platform} />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-[15px] text-slate-900 break-words">{p.name || PLATFORM_NAME[p.platform]}</p>
                  <p className="text-[13px] text-slate-500 break-all">{p.pixelId}</p>
                  <p className="text-[13px] text-slate-600 mt-1">{where(p)}</p>
                  <p className={`text-[13px] mt-1 flex items-start gap-1.5 ${p.token || p.shared ? 'text-emerald-700' : 'text-amber-800'}`}>
                    {p.token || p.shared ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-px" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-px" />}
                    {p.token || p.shared ? 'Avisa las ventas también desde el servidor' : 'Sin token: se pierden ventas de iPhone y de quienes bloquean anuncios'}
                  </p>
                </div>
                <Switch
                  on={p.active}
                  disabled={!data.canManage || Boolean(busy)}
                  label={`Píxel ${p.name || p.pixelId}`}
                  onChange={() => run(p.id, () => pixelsApi('/api/pixels', 'PUT', { id: p.id, active: !p.active }), p.active ? 'Píxel apagado: ya no se carga en tus landings.' : 'Píxel encendido.')}
                />
              </div>
              {data.canManage && (
                <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 sm:pl-[54px]">
                  <button type="button" className="h-9 text-[13px] font-semibold text-brand-navy inline-flex items-center gap-1.5 hover:underline" onClick={() => setForm({ id: p.id, platform: p.platform, pixelId: p.pixelId, name: p.name, token: '', all: p.landings === 'all', landings: p.landings === 'all' ? [] : p.landings.filter(nameOf), had: p })}>
                    <Pencil className="w-3.5 h-3.5" /> Editar
                  </button>
                  <button type="button" disabled={Boolean(busy)} className="h-9 text-[13px] font-semibold text-red-600 inline-flex items-center gap-1.5 hover:underline disabled:opacity-50" onClick={() => remove(p)}>
                    <Trash2 className="w-3.5 h-3.5" /> Eliminar
                  </button>
                  {(p.token || p.shared) && <TestPixel pixel={p} />}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {data.landings.some((l) => l.published) && <AdLinks landings={data.landings.filter((l) => l.published)} first={data.pixels[0]?.platform || 'meta'} />}
      <ConversionsCard canManage={data.canManage} whatsapp={info?.whatsapp} />

      {form && (
        <PixelForm
          initial={form}
          landings={data.landings}
          onClose={() => setForm(null)}
          onSaved={(d, edited) => {
            apply(d);
            setForm(null);
            setMsg({ ok: true, text: edited ? 'Cambios guardados.' : 'Píxel agregado. Ya funciona en las landings que elegiste.' });
          }}
        />
      )}
    </div>
  );
}

function Switch({ on, disabled, label, onChange }: { on: boolean; disabled?: boolean; label: string; onChange: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onChange} className={`relative w-12 h-7 rounded-full transition-colors shrink-0 disabled:opacity-60 ${on ? 'bg-emerald-500' : 'bg-slate-300'}`}>
      <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  );
}

// Sends a visit with the platform's test code: shows there within seconds, and tells here if the token isn't this pixel's.
function TestPixel({ pixel }: { pixel: PixelRow }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await pixelsApi('/api/pixels/test', 'POST', { id: pixel.id, code });
      setMsg({ ok: true, text: `${pixel.platform === 'meta' ? 'Facebook' : 'TikTok'} recibió la prueba. Mírala en su pantalla de eventos de prueba.` });
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" aria-expanded={open} className="h-9 text-[13px] font-semibold text-brand-navy hover:underline" onClick={() => setOpen((v) => !v)}>
        Probar
      </button>
      {open && (
        <form onSubmit={send} className="basis-full bg-slate-50 rounded-xl p-3.5 space-y-2.5">
          <label htmlFor={`test-${pixel.id}`} className="block text-[13px] text-slate-700">
            {WHERE[pixel.platform].test}{' '}
            <a href={WHERE[pixel.platform].href} target="_blank" rel="noreferrer" className="font-semibold text-brand-navy underline underline-offset-2">Abrir</a>
          </label>
          <div className="flex gap-2">
            <input id={`test-${pixel.id}`} className={input} placeholder="TEST12345" value={code} onChange={(e) => setCode(e.target.value.trim())} autoComplete="off" />
            <button disabled={busy || !code} className={primary}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Enviar</button>
          </div>
          {msg && <p role="status" className={`text-[13px] ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p>}
        </form>
      )}
    </>
  );
}

function AdLinks({ landings, first }: { landings: PixelsData['landings']; first: PixelPlatform }) {
  const [id, setId] = useState(landings[0].id);
  const [platform, setPlatform] = useState<PixelPlatform>(first);
  const [done, setDone] = useState(false);
  const landing = landings.find((l) => l.id === id) || landings[0];
  const url = adLink(landingLink(landing.slug), platform);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt('Copia este enlace:', url);
    }
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  };
  return (
    <section className={`${card} p-5 space-y-3`}>
      <div>
        <h2 className="text-[15px] font-semibold text-slate-900">Enlace para tu anuncio</h2>
        <p className="text-[13px] text-slate-600">Pégalo como destino del anuncio y cada pedido dirá qué campaña lo trajo.</p>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <select aria-label="Landing" className={input} value={landing.id} onChange={(e) => setId(e.target.value)}>
          {landings.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </select>
        <div className="flex rounded-xl bg-slate-100 p-1 shrink-0" role="group" aria-label="Plataforma del anuncio">
          {(['meta', 'tiktok'] as PixelPlatform[]).map((p) => (
            <button key={p} type="button" aria-pressed={platform === p} onClick={() => setPlatform(p)} className={`h-9 px-4 flex-1 rounded-lg text-[13px] font-semibold ${platform === p ? 'bg-white shadow-sm text-slate-900' : 'text-slate-600'}`}>
              {p === 'meta' ? 'Facebook' : 'TikTok'}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
        <p className="flex-1 min-w-0 text-[13px] text-slate-700 bg-slate-50 rounded-xl px-3.5 py-2.5 break-all">{url}</p>
        <button type="button" onClick={copy} className={secondary}>
          {done ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {done ? 'Copiado' : 'Copiar enlace'}
        </button>
      </div>
    </section>
  );
}

function PixelForm({ initial, landings, onClose, onSaved }: { initial: Form; landings: PixelsData['landings']; onClose: () => void; onSaved: (d: Overview, edited: boolean) => void }) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const set = (patch: Partial<Form>) => {
    setError(null);
    setF((x) => ({ ...x, ...patch }));
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', key);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', key);
    };
  }, [busy, onClose]);
  const p = f.platform;
  const moved = Boolean(f.had && f.had.pixelId !== f.pixelId);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    if (!validPixelId(p, f.pixelId)) return setError(PIXEL_ID_HELP[p]);
    if (!f.all && !f.landings.length) return setError('Elige al menos una landing, o marca «Todas mis landings».');
    setBusy(true);
    setError(null);
    try {
      const d = await pixelsApi<Overview>('/api/pixels', 'PUT', { id: f.id, platform: p, pixelId: f.pixelId, name: f.name, landings: f.all ? 'all' : f.landings, ...(f.token.trim() ? { token: f.token.trim() } : {}) });
      onSaved(d, Boolean(f.id));
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };
  const shown = landings.filter((l) => l.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/50 flex items-end sm:items-center justify-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="pixel-form-title" className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92dvh] flex flex-col">
        <div className="flex items-center gap-2 px-5 h-14 border-b border-slate-100 shrink-0">
          {p && !f.id && (
            <button type="button" aria-label="Volver" onClick={() => { set({ platform: null, pixelId: '', token: '' }); }} className="w-9 h-9 -ml-2 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100">
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h2 id="pixel-form-title" className="text-base font-semibold text-slate-900 flex-1">{!p ? '¿De qué plataforma es?' : f.id ? 'Editar píxel' : `Píxel de ${PLATFORM_NAME[p]}`}</h2>
          <button type="button" aria-label="Cerrar" onClick={onClose} disabled={busy} className="w-9 h-9 -mr-2 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        {!p ? (
          <div className="p-5 space-y-3">
            {(['meta', 'tiktok'] as PixelPlatform[]).map((x) => (
              <button key={x} type="button" onClick={() => set({ platform: x })} className="w-full flex items-center gap-3.5 p-4 rounded-xl border border-slate-200 text-left hover:border-brand-navy hover:bg-slate-50">
                <PlatformLogo platform={x} />
                <span className="text-[15px] font-semibold text-slate-900">{PLATFORM_NAME[x]}</span>
              </button>
            ))}
          </div>
        ) : (
          <form onSubmit={save} className="flex flex-col min-h-0">
            <div className="p-5 space-y-5 overflow-y-auto">
              <div>
                <label htmlFor="px-id" className="block text-sm font-semibold text-slate-900 mb-1">ID del píxel</label>
                <input id="px-id" className={input} autoFocus autoComplete="off" inputMode={p === 'meta' ? 'numeric' : 'text'} placeholder={WHERE[p].idExample} value={f.pixelId} onChange={(e) => set({ pixelId: cleanPixelId(p, e.target.value) })} />
                <p className="text-[13px] text-slate-500 mt-1.5">
                  {WHERE[p].id}{' '}
                  <a href={WHERE[p].href} target="_blank" rel="noreferrer" className="font-semibold text-brand-navy inline-flex items-center gap-1 hover:underline">
                    {WHERE[p].link} <ExternalLink className="w-3 h-3" />
                  </a>
                </p>
              </div>
              <div>
                <label htmlFor="px-token" className="block text-sm font-semibold text-slate-900 mb-1">
                  Token de acceso <span className="font-normal text-slate-500">(recomendado)</span>
                </label>
                <input id="px-token" className={input} type="password" autoComplete="new-password" placeholder={f.had?.token && !moved ? `Guardado: ${f.had.token}. Pega otro para cambiarlo` : 'Pega aquí el token'} value={f.token} onChange={(e) => set({ token: e.target.value })} />
                <p className="text-[13px] text-slate-500 mt-1.5">{WHERE[p].token} Con él también se avisan las ventas que el navegador bloquea y las que se confirman después.</p>
                {moved && f.had && (f.had.token || f.had.shared) && !f.token && <p className="text-[13px] text-amber-800 mt-1.5">Cambiaste el ID: pega también el token de ese píxel.</p>}
              </div>
              <div>
                <label htmlFor="px-name" className="block text-sm font-semibold text-slate-900 mb-1">
                  Nombre <span className="font-normal text-slate-500">(opcional)</span>
                </label>
                <input id="px-name" className={input} maxLength={60} placeholder="Ej. Cuenta principal" value={f.name} onChange={(e) => set({ name: e.target.value })} />
              </div>
              <fieldset>
                <legend className="text-sm font-semibold text-slate-900 mb-2">¿En qué landings funciona?</legend>
                <div className="grid sm:grid-cols-2 gap-2">
                  {([[true, 'Todas mis landings', 'También las que crees después'], [false, 'Solo algunas', 'Eliges cuáles']] as [boolean, string, string][]).map(([v, t, s]) => (
                    <label key={t} className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${f.all === v ? 'border-brand-navy bg-brand-navy/5' : 'border-slate-200'}`}>
                      <input type="radio" name="px-where" className="mt-1 accent-brand-navy" checked={f.all === v} onChange={() => set({ all: v })} />
                      <span className="text-[13px] text-slate-600">
                        <strong className="block text-sm font-semibold text-slate-900">{t}</strong>
                        {s}
                      </span>
                    </label>
                  ))}
                </div>
                {!f.all && (
                  <div className="mt-3 border border-slate-200 rounded-xl overflow-hidden">
                    {landings.length > 8 && <input aria-label="Buscar landing" className="w-full h-11 px-3.5 text-sm border-b border-slate-200 outline-none" placeholder="Buscar landing" value={q} onChange={(e) => setQ(e.target.value)} />}
                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                      {shown.map((l) => (
                        <label key={l.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm text-slate-800 cursor-pointer hover:bg-slate-50">
                          <input type="checkbox" className="w-4 h-4 accent-brand-navy shrink-0" checked={f.landings.includes(l.id)} onChange={(e) => set({ landings: e.target.checked ? [...f.landings, l.id] : f.landings.filter((x) => x !== l.id) })} />
                          <span className="min-w-0 break-words">{l.name}{!l.published && <span className="text-slate-500"> (sin publicar)</span>}</span>
                        </label>
                      ))}
                      {!shown.length && <p className="px-3.5 py-3 text-sm text-slate-500">{landings.length ? 'Ninguna landing con ese nombre.' : 'Todavía no tienes landings.'}</p>}
                    </div>
                  </div>
                )}
              </fieldset>
            </div>
            <div className="px-5 py-4 border-t border-slate-100 shrink-0 space-y-3">
              {error && <p role="alert" className="text-[13px] text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={onClose} disabled={busy} className={secondary}>Cancelar</button>
                <button disabled={busy || !f.pixelId} className={primary}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} {f.id ? 'Guardar cambios' : 'Agregar píxel'}</button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
