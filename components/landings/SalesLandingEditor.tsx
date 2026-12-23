'use client';

// Editor for AI-generated landings (layout "sales-v2"): every section is editable,
// changes autosave to the browser and show live in the preview iframe.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Monitor,
  Smartphone,
  ExternalLink,
  Copy,
  Check,
  ChevronDown,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Upload,
  Wand2,
  Loader2,
  AlertCircle,
  Star,
  Tag,
  Image as ImageIcon,
  Type,
  MessageSquareQuote,
  HelpCircle,
  Palette,
  Search as SearchIcon,
  X,
} from 'lucide-react';
import { logiStore } from '@/lib/store';
import { LandingPageConfig, LandingDesign, SalesPageContent, ReviewItem, FAQItem, BenefitItem, ImageSection, ImpactContent } from '@/lib/types';
import { buildCombos, ICON_NAMES } from '@/lib/landing-ai';
import { DROPS_STYLES, IMPACT_STYLES, heroAspect } from '@/lib/landing-styles';
import { fmtSeconds, parseSeconds, parseVturb, type VslStats } from '@/lib/vsl';
import { DEFAULT_THANK_YOU } from '@/lib/whatsapp-link';
import { extraFor, extraTitle, MAX_EXTRA_UNITS, type ExtraOffer } from '@/lib/extra-offer';
import { DEFAULT_COUNTDOWN } from '@/lib/offer-countdown';
import { compressImage, fileToDataUrl, isGif, uploadGif } from '@/lib/image-utils';
import { isCloud, pushLanding, swapStrings } from '@/lib/cloud';
import { landingLink, storeDomain } from '@/components/account/DomainsCard';
import LandingPixels from '@/components/pixels/LandingPixels';

// ---------- small form primitives ----------
const inputCls =
  'w-full text-sm px-3 py-2 rounded-lg border border-slate-300 bg-white outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 transition';

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-700 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-500 mt-1">{hint}</span>}
    </label>
  );
}

function Text({ label, value, onChange, multiline, hint, placeholder }: { label: string; value?: string; onChange: (v: string) => void; multiline?: boolean; hint?: string; placeholder?: string }) {
  return (
    <Field label={label} hint={hint}>
      {multiline ? (
        <textarea className={`${inputCls} min-h-[72px] resize-y`} value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      ) : (
        <input className={inputCls} value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      )}
    </Field>
  );
}

function IconSelect({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  return (
    <select className={`${inputCls} w-auto`} value={value || 'Sparkles'} onChange={(e) => onChange(e.target.value)} aria-label="Icono">
      {ICON_NAMES.map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
    </select>
  );
}

function RowTools({ onUp, onDown, onRemove }: { onUp?: () => void; onDown?: () => void; onRemove?: () => void }) {
  const b = 'w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30';
  return (
    <div className="flex items-center gap-0.5">
      <button type="button" className={b} onClick={onUp} disabled={!onUp} aria-label="Subir"><ArrowUp className="w-3.5 h-3.5" /></button>
      <button type="button" className={b} onClick={onDown} disabled={!onDown} aria-label="Bajar"><ArrowDown className="w-3.5 h-3.5" /></button>
      <button type="button" className={`${b} hover:text-red-600 hover:bg-red-50`} onClick={onRemove} disabled={!onRemove} aria-label="Quitar"><Trash2 className="w-3.5 h-3.5" /></button>
    </div>
  );
}

function Group({ title, children, defaultOpen = false }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="group rounded-xl border border-slate-200 bg-white" open={defaultOpen}>
      <summary className="flex items-center justify-between px-4 py-3 cursor-pointer list-none text-sm font-semibold text-slate-900">
        {title}
        <ChevronDown className="w-4 h-4 text-slate-400 transition group-open:rotate-180" />
      </summary>
      <div className="px-4 pb-4 space-y-3">{children}</div>
    </details>
  );
}

const move = <T,>(arr: T[], i: number, dir: -1 | 1): T[] => {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return arr;
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const PALETTES: { name: string; d: LandingDesign }[] = [
  { name: 'Cálido', d: { primary: '#FFC83D', accent: '#E2611B', dark: '#2B2118', light: '#FFF7E6', vibe: 'warm' } },
  { name: 'Rosa', d: { primary: '#F43F7A', accent: '#8B5CF6', dark: '#2A1020', light: '#FFF1F5', vibe: 'fresh' } },
  { name: 'Verde', d: { primary: '#22C55E', accent: '#0F766E', dark: '#0F2A1D', light: '#F0FDF4', vibe: 'fresh' } },
  { name: 'Azul', d: { primary: '#2563EB', accent: '#0D9488', dark: '#0F172A', light: '#F1F5FF', vibe: 'tech' } },
  { name: 'Elegante', d: { primary: '#C8A15A', accent: '#111827', dark: '#1C1917', light: '#FAF7F2', vibe: 'luxury' } },
];

type Tab = 'content' | 'offers' | 'images' | 'reviews' | 'faq' | 'design' | 'seo';
const TABS: { id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'content', label: 'Textos', icon: Type },
  { id: 'offers', label: 'Ofertas', icon: Tag },
  { id: 'images', label: 'Imágenes', icon: ImageIcon },
  { id: 'reviews', label: 'Reseñas', icon: MessageSquareQuote },
  { id: 'faq', label: 'Preguntas', icon: HelpCircle },
  { id: 'design', label: 'Diseño', icon: Palette },
  { id: 'seo', label: 'Píxel y SEO', icon: SearchIcon },
];

// ---------- review photo: a round picture, cropped square and small ----------
function AvatarPicker({ src, name, onChange }: { src?: string; name?: string; onChange: (v: string | undefined) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await squareThumb(await fileToDataUrl(file), 240));
    } catch {
      /* unreadable image: keep the current one */
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        title={src ? 'Cambiar foto' : 'Subir foto del cliente'}
        className="w-10 h-10 rounded-full overflow-hidden border border-slate-300 bg-white flex items-center justify-center text-slate-400 hover:border-slate-400"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : src ? <img src={src} alt="" className="w-full h-full object-cover" /> : name?.trim() ? <span className="text-sm font-bold text-slate-500">{name.trim().charAt(0).toUpperCase()}</span> : <Upload className="w-4 h-4" />}
      </button>
      {src && (
        <button type="button" onClick={() => onChange(undefined)} title="Quitar foto" className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-white border border-slate-300 text-slate-500 hover:text-red-600 flex items-center justify-center">
          <X className="w-2.5 h-2.5" />
        </button>
      )}
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
    </div>
  );
}

// Center-crops a picture to a square JPEG of `size` px.
function squareThumb(dataUrl: string, size: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('canvas'));
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('image'));
    img.src = dataUrl;
  });
}

// ---------- image slot (upload / remove / regenerate with AI) ----------
function ImageSlot({
  label,
  src,
  onChange,
  aiPrompt,
  aspect,
  generate,
}: {
  label: string;
  src?: string;
  onChange: (v: string | undefined) => void;
  aiPrompt?: string;
  aspect?: string;
  generate?: (prompt: string, aspect: string) => Promise<string>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(aiPrompt || '');
  const [showPrompt, setShowPrompt] = useState(false);

  const upload = async (file?: File) => {
    if (!file) return;
    setErr(null);
    try {
      if (isGif(file)) {
        // GIFs go up as they are so they keep moving.
        setBusy(true);
        onChange(await uploadGif(file));
        if (file.size > 3 * 1024 * 1024) setErr(`El GIF pesa ${(file.size / 1024 / 1024).toFixed(1)} MB: la página puede cargar más lento en celulares. Si puedes, redúcelo a menos de 3 MB.`);
      } else onChange(await compressImage(await fileToDataUrl(file), 1280, 0.82));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const regen = async () => {
    if (!generate || !prompt.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      onChange(await generate(prompt.trim(), aspect || '1:1'));
      setShowPrompt(false);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="flex gap-3">
        <div className="w-20 h-20 rounded-lg bg-slate-100 overflow-hidden flex-shrink-0 flex items-center justify-center">
          {busy ? <Loader2 className="w-5 h-5 animate-spin text-slate-400" /> : src ? <img src={src} alt="" className="w-full h-full object-cover" /> : <ImageIcon className="w-5 h-5 text-slate-300" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-semibold text-slate-800 mb-2">{label}</div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => fileRef.current?.click()} className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:border-slate-300 inline-flex items-center gap-1">
              <Upload className="w-3.5 h-3.5" /> Subir
            </button>
            {generate && (
              <button type="button" onClick={() => setShowPrompt((v) => !v)} disabled={busy} className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:border-slate-300 inline-flex items-center gap-1 disabled:opacity-50">
                <Wand2 className="w-3.5 h-3.5" /> Generar con IA
              </button>
            )}
            {src && (
              <button type="button" onClick={() => onChange(undefined)} className="h-8 px-2.5 rounded-lg text-xs font-medium text-slate-500 hover:text-red-600 hover:bg-red-50 inline-flex items-center gap-1">
                <Trash2 className="w-3.5 h-3.5" /> Quitar
              </button>
            )}
          </div>
        </div>
      </div>
      {showPrompt && generate && (
        <div className="mt-3 space-y-2">
          <textarea className={`${inputCls} min-h-[64px] text-xs`} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe la escena (en inglés funciona mejor). Ej: the product on a wooden table, soft morning light" />
          <button type="button" onClick={regen} disabled={busy || !prompt.trim()} className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />} Generar imagen
          </button>
        </div>
      )}
      {err && <p className="mt-2 text-[11px] text-red-600">{err}</p>}
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
    </div>
  );
}

// =====================================================================
export default function SalesLandingEditor({ initial }: { initial: LandingPageConfig }) {
  const [config, setConfig] = useState<LandingPageConfig>(initial);
  const [tab, setTab] = useState<Tab>('content');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'full' | 'cloud-error'>('saved');
  const [cloudOn, setCloudOn] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const firstRender = useRef(true);

  const s = config.sales!;
  const d = config.design!;

  // ----- updates -----
  const update = useCallback((patch: Partial<LandingPageConfig>) => setConfig((c) => ({ ...c, ...patch })), []);
  const updateSales = useCallback((patch: Partial<SalesPageContent>) => setConfig((c) => ({ ...c, sales: { ...c.sales!, ...patch } })), []);
  const updateDesign = (patch: Partial<LandingDesign>) => setConfig((c) => ({ ...c, design: { ...c.design!, ...patch } }));
  // "Impacto Premium" texts.
  const updateImpact = (patch: Partial<ImpactContent>) => setConfig((c) => ({ ...c, impact: { ...c.impact!, ...patch } }));
  const isImpact = config.template === 'impact' && Boolean(config.impact);
  // Botánico / Pop: extra sections (product spotlight, routine week by week, how to use it).
  const isDrops = isImpact && DROPS_STYLES.includes(config.impact!.style || 'impact');
  const routine = config.impact?.routine || { title: 'Tu rutina, de la mañana a la noche', text: '', weeksTitle: 'Qué observar semana a semana', weeks: [] };
  const howTo = config.impact?.howTo || { title: 'Cómo integrarlo a tu rutina', steps: [] };
  const setRoutine = (patch: Partial<NonNullable<ImpactContent['routine']>>) => updateImpact({ routine: { ...routine, ...patch } });
  const setHowTo = (patch: Partial<NonNullable<ImpactContent['howTo']>>) => updateImpact({ howTo: { ...howTo, ...patch } });

  // ----- live preview -----
  const postPreview = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'lp-preview', config }, window.location.origin);
  }, [config]);
  const [ownDomain, setOwnDomain] = useState<string | null>(null);
  useEffect(() => {
    storeDomain().then(setOwnDomain);
  }, []);
  useEffect(() => {
    const t = setTimeout(postPreview, 120);
    return () => clearTimeout(t);
  }, [postPreview]);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === 'lp-preview-ready') postPreview();
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [postPreview]);

  // ----- autosave (browser + Supabase) -----
  useEffect(() => {
    isCloud().then(setCloudOn);
  }, []);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSaveState('saving');
    const t = setTimeout(async () => {
      const localOk = logiStore.trySaveLanding(config);
      if (!(await isCloud())) {
        setSaveState(localOk ? 'saved' : 'full');
        return;
      }
      try {
        const res = await pushLanding(config);
        setCloudError(null);
        setSaveState('saved');
        // Uploaded images come back as URLs: swap them in so they aren't sent again.
        if (res && Object.keys(res.replaced).length) setConfig((c) => swapStrings(c, res.replaced));
      } catch (e: any) {
        setCloudError(e.message);
        setSaveState('cloud-error');
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [config]);

  // ----- offers -----
  const countdown = { ...DEFAULT_COUNTDOWN, ...(config.countdown || {}) };
  const regularUnit = (() => {
    const c = config.combos[0];
    return c && c.regularPrice > c.promoPrice ? Math.round(c.regularPrice / c.units) : 0;
  })();
  const offers = config.combos.map((c) => ({ units: c.units, price: c.promoPrice, label: c.badge || '', popular: !!c.isPopular, selected: !!c.isDefault }));
  const applyOffers = (next: { units: number; price: number; label: string; popular: boolean; selected: boolean }[], unit = regularUnit) => {
    const sorted = [...next].sort((a, b) => a.units - b.units);
    const combos = buildCombos(sorted, unit, config.currency);
    const entry = combos[0];
    const promoPrice = entry?.promoPrice || 0;
    const regularPrice = entry?.regularPrice || promoPrice;
    const discount = Math.max(0, Math.round(((regularPrice - promoPrice) / (regularPrice || 1)) * 100));
    update({ combos, promoPrice, regularPrice, discountBadge: discount > 0 ? `-${discount}%` : '' });
  };
  // Keep empty/incomplete rows editable while typing: store drafts locally.
  const [offerDrafts, setOfferDrafts] = useState(() => offers.map((o) => ({ units: String(o.units), price: String(o.price), label: o.label, popular: o.popular, selected: o.selected })));
  const [unitDraft, setUnitDraft] = useState(regularUnit ? String(regularUnit) : '');
  const commitOffers = (drafts: typeof offerDrafts, unit = unitDraft) => {
    setOfferDrafts(drafts);
    const valid = drafts.map((o) => ({ units: Number(o.units) || 0, price: Number(o.price) || 0, label: o.label, popular: o.popular, selected: o.selected })).filter((o) => o.units > 0 && o.price > 0);
    if (valid.length) applyOffers(valid, Number(unit) || 0);
  };

  // "Oferta extra" of the order form.
  const extra: ExtraOffer = config.extraOffer || { enabled: false, units: 1, price: 0 };
  const setExtra = (patch: Partial<ExtraOffer>) => update({ extraOffer: { ...extra, ...patch } });
  const extraHidden = config.combos.filter((c) => !extraFor(config, c));
  const extraDear = extra.units > 0 && extra.price > 0 && config.combos.length > 0 && extra.price / extra.units >= config.combos[0].promoPrice / config.combos[0].units;

  // ----- AI image generation (uses the configured image provider) -----
  const generateImage = useCallback(
    async (prompt: string, aspect: string) => {
      const ref = await compressImage(config.mainImage, 1024, 0.85);
      const small = await compressImage(config.mainImage, 500, 0.85);
      const res = await fetch('/api/landing/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: ref,
          referenceImage: small,
          prompt,
          aspectRatio: aspect,
          palette: `${d.primary}, ${d.accent}, ${d.dark}`,
          geminiApiKey: logiStore.getGeminiApiKey() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
      return compressImage(data.image, aspect === '16:9' ? 1600 : 1100, 0.8);
    },
    [config.mainImage, d.primary, d.accent, d.dark]
  );

  // Designed image sections: same art direction as when the page was created.
  const generateDesign = useCallback(
    async (prompt: string, aspect: string) => {
      const ref = await compressImage(config.mainImage, 1024, 0.85);
      const small = await compressImage(config.mainImage, 500, 0.85);
      const res = await fetch('/api/landing/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'design',
          imageBase64: ref,
          referenceImage: small,
          prompt,
          aspectRatio: aspect,
          artDirection: config.artConcept?.artDirection,
          geminiApiKey: logiStore.getGeminiApiKey() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
      return compressImage(data.image, 1080, 0.82);
    },
    [config.mainImage, config.artConcept?.artDirection]
  );
  const updateSection = (id: string, patch: Partial<ImageSection>) =>
    setConfig((c) => ({ ...c, imageSections: (c.imageSections || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));

  const copyLink = () => {
    const url = config.slug ? landingLink(config.slug, config.publishedUrl) : window.location.origin + config.publishedUrl;
    navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // ---------------------------------------------------------------
  return (
    <div className="h-screen flex flex-col bg-slate-100">
      {/* Top bar */}
      <header className="h-14 flex-shrink-0 bg-white border-b border-slate-200 flex items-center gap-3 px-3 sm:px-4">
        <Link href="/landings" className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100" aria-label="Volver">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 truncate">{config.productName}</div>
          <div className="text-[11px] text-slate-500 flex items-center gap-1">
            {saveState === 'saving' && (<><Loader2 className="w-3 h-3 animate-spin" /> Guardando…</>)}
            {saveState === 'saved' && (<><Check className="w-3 h-3 text-emerald-600" /> {cloudOn ? 'Guardado y publicado' : 'Guardado en este navegador'}</>)}
            {saveState === 'cloud-error' && (<span className="text-red-600 flex items-center gap-1" title={cloudError || ''}><AlertCircle className="w-3 h-3" /> No se pudo publicar en la nube</span>)}
            {saveState === 'full' && (<span className="text-red-600 flex items-center gap-1"><AlertCircle className="w-3 h-3" /> Sin espacio en el navegador: quita imágenes o borra landings antiguas</span>)}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <div className="hidden sm:flex items-center rounded-lg border border-slate-200 p-0.5">
            {(['desktop', 'mobile'] as const).map((dv) => (
              <button key={dv} onClick={() => setDevice(dv)} className={`h-8 w-9 rounded-md flex items-center justify-center ${device === dv ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-900'}`} aria-label={dv === 'desktop' ? 'Vista escritorio' : 'Vista móvil'}>
                {dv === 'desktop' ? <Monitor className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
              </button>
            ))}
          </div>
          <button onClick={copyLink} className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:border-slate-300 inline-flex items-center gap-1.5">
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            <span className="hidden md:inline">{copied ? 'Copiado' : 'Copiar enlace'}</span>
          </button>
          <a href={ownDomain && config.slug ? `https://${ownDomain}/${config.slug}` : config.publishedUrl} target="_blank" rel="noreferrer" className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-slate-800">
            <ExternalLink className="w-4 h-4" />
            <span className="hidden md:inline">Ver landing</span>
          </a>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Side panel */}
        <aside className="w-full sm:w-[400px] flex-shrink-0 bg-slate-50 border-r border-slate-200 flex flex-col min-h-0">
          <nav className="flex flex-wrap gap-1 p-2 border-b border-slate-200 bg-white">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex-shrink-0 h-9 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </nav>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {tab === 'content' && (
              <Group title="Video de ventas (VSL con vturb)" defaultOpen={Boolean(config.vsl?.enabled)}>
                <label className="text-sm text-slate-700 flex items-center gap-2">
                  <input type="checkbox" checked={Boolean(config.vsl?.enabled)} onChange={(e) => update({ vsl: { embed: '', ...(config.vsl || {}), enabled: e.target.checked } })} /> Mostrar un video arriba del todo
                </label>
                {config.vsl?.enabled && (
                  <>
                    <Field label="Código del video de vturb" hint="En vturb: tu video → Exportar / Insertar → copia el código JS completo y pégalo aquí.">
                      <textarea
                        className={`${inputCls} min-h-[96px] font-mono text-[11px]`}
                        value={config.vsl.embed}
                        onChange={(e) => update({ vsl: { ...config.vsl!, embed: e.target.value } })}
                        placeholder='<vturb-smartplayer id="vid-…"></vturb-smartplayer> <script …player.js…></script>'
                      />
                    </Field>
                    {config.vsl.embed.trim() &&
                      (parseVturb(config.vsl.embed) ? (
                        <p className="text-[11px] text-emerald-700">✓ Video de vturb reconocido.</p>
                      ) : (
                        <p className="text-[11px] text-red-600">No reconocimos el código. Debe ser el código JS de vturb, con «vturb-smartplayer» (o «vid_») y el enlace a «player.js».</p>
                      ))}
                    <Text label="Título sobre el video (opcional)" value={config.vsl.title} onChange={(v) => update({ vsl: { ...config.vsl!, title: v } })} placeholder="Mira este video antes de que lo quiten" />
                    <Field label="Minuto en que aparece el botón de comprar" hint="Ej. 2:30. Cuenta el tiempo que la persona VE el video, no el tiempo en la página. En ese minuto aparece el botón de Konnexa encima del video y se abre el resto de la landing. Vacío = todo se ve desde el inicio.">
                      <input
                        className={inputCls}
                        defaultValue={fmtSeconds(config.vsl.revealSeconds)}
                        placeholder="2:30"
                        onBlur={(e) => update({ vsl: { ...config.vsl!, revealSeconds: parseSeconds(e.target.value) } })}
                      />
                    </Field>
                    <Field label="Dónde sale el botón sobre el video">
                      <div className="grid grid-cols-3 gap-1.5">
                        {([['top', 'Arriba'], ['center', 'Centro'], ['bottom', 'Abajo']] as const).map(([id, label]) => {
                          const on = (config.vsl!.buttonPosition || 'center') === id;
                          return (
                            <button key={id} type="button" onClick={() => update({ vsl: { ...config.vsl!, buttonPosition: id } })} className={`h-8 rounded-lg text-xs font-semibold border ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'}`}>
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </Field>
                    <Text label="Texto del botón" value={config.vsl.buttonText} onChange={(v) => update({ vsl: { ...config.vsl!, buttonText: v } })} placeholder="¡Quiero el mío!" />
                    <p className="text-[11px] text-slate-500">Quita el botón de compra en vturb: el de Konnexa abre el formulario de pedido y cuenta los clics. Mientras tanto solo se ve el video: si la persona no le da play o lo pausa, no aparece. Quien ya llegó a ese minuto lo ve de una cuando vuelve. Si el video no puede cargar (por ejemplo, un bloqueador), todo se abre a los 25 segundos para no perder la venta. Funciona con el player nuevo de vturb. En esta vista previa siempre se ve todo.</p>
                    <VslStatsBox stats={config.vslStats} />
                  </>
                )}
              </Group>
            )}

            {tab === 'content' && config.impact && (
              <Group title="Estilo de la página" defaultOpen>
                <div className="grid grid-cols-2 gap-2">
                  {IMPACT_STYLES.map((x) => {
                    const on = isImpact && (config.impact!.style || 'impact') === x.id;
                    return (
                      <button
                        key={x.id}
                        type="button"
                        onClick={() => setConfig((c) => ({ ...c, template: 'impact', impact: { ...c.impact!, style: x.id } }))}
                        className={`text-left rounded-lg border overflow-hidden text-xs ${on ? 'border-slate-900 ring-2 ring-slate-900/10' : 'border-slate-200 hover:border-slate-300'}`}
                      >
                        <img src={`/landing-styles/${x.id}.webp`} alt="" className="w-full aspect-[16/9] object-cover object-top bg-slate-100" loading="lazy" />
                        <span className="block p-2">
                          <strong className="block text-slate-900">{x.name}</strong>
                          <span className="text-slate-500">{x.text}</span>
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => update({ template: 'brand' })}
                    className={`text-left rounded-lg border p-2.5 text-xs ${!isImpact ? 'border-slate-900 ring-2 ring-slate-900/10' : 'border-slate-200 hover:border-slate-300'}`}
                  >
                    <strong className="block text-slate-900">Página de marca</strong>
                    <span className="text-slate-500">La versión clara y clásica</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">Cambiar el estilo no cambia tus textos ni precios. Las fotos ya creadas se quedan; si quieres fotos en el ambiente del nuevo estilo, vuelve a crearlas abajo en “Fotos de Impacto Premium”.</p>
              </Group>
            )}

            {tab === 'content' && isImpact && (
              <>
                <p className="text-[11px] text-slate-500 px-1">
                  Consejo: <code>**palabra**</code> la pinta del color principal y <code>|</code> hace un salto de línea en el título grande.
                </p>
                <Group title="Barra y portada" defaultOpen>
                  <Text label="Marca (arriba a la izquierda)" value={s.brandName} onChange={(v) => updateSales({ brandName: v })} hint="La segunda palabra sale en el color principal." />
                  <Text label="Barra de oferta (arriba)" value={config.impact!.topBar} onChange={(v) => updateImpact({ topBar: v })} hint="El contador se configura en Ofertas → Contador de oferta." />
                  <Text label="Etiqueta sobre el título" value={config.impact!.heroKicker} onChange={(v) => updateImpact({ heroKicker: v })} />
                  <Text label="Título grande" value={config.impact!.heroTitle} onChange={(v) => updateImpact({ heroTitle: v })} placeholder="Recupera tu **energía** | y tu confianza" />
                  <Text label="Texto bajo el título" value={config.impact!.heroText} onChange={(v) => updateImpact({ heroText: v })} multiline />
                  {isDrops ? (
                    <p className="text-[11px] text-slate-500">En este estilo la portada muestra la oferta marcada como «Más vendido» (cantidad, precio y % de ahorro). Se cambia en Ofertas.</p>
                  ) : (
                    <Text label="Beneficios con ✓ (uno por línea, máx. 4)" value={config.impact!.heroBullets.join('\n')} onChange={(v) => updateImpact({ heroBullets: v.split('\n').slice(0, 4) })} multiline />
                  )}
                  <Text label="WhatsApp" value={config.whatsappNumber} onChange={(v) => update({ whatsappNumber: v })} placeholder="+57 300 000 0000" />
                </Group>

                <Group title="Sellos de confianza">
                  {config.impact!.trust.map((x, i, arr) => (
                    <div key={i} className="rounded-lg border border-slate-200 p-2 space-y-1.5 bg-slate-50/60">
                      <div className="flex items-center gap-1.5">
                        <IconSelect value={x.icon} onChange={(v) => updateImpact({ trust: arr.map((y, j) => (j === i ? { ...y, icon: v } : y)) })} />
                        <input className={inputCls} value={x.title} onChange={(e) => updateImpact({ trust: arr.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)) })} placeholder="Envío gratis" />
                      </div>
                      <input className={inputCls} value={x.text} onChange={(e) => updateImpact({ trust: arr.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)) })} placeholder="A todo el país" />
                    </div>
                  ))}
                </Group>

                <Group title="Beneficios">
                  <Text label="Título" value={config.impact!.benefitsTitle} onChange={(v) => updateImpact({ benefitsTitle: v })} />
                  {config.impact!.benefits.map((x, i, arr) => (
                    <div key={i} className="rounded-lg border border-slate-200 p-2 space-y-1.5 bg-slate-50/60">
                      <div className="flex items-center gap-1.5">
                        <IconSelect value={x.icon} onChange={(v) => updateImpact({ benefits: arr.map((y, j) => (j === i ? { ...y, icon: v } : y)) })} />
                        <input className={inputCls} value={x.title} onChange={(e) => updateImpact({ benefits: arr.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)) })} placeholder="Título" />
                      </div>
                      <textarea className={`${inputCls} min-h-[48px]`} value={x.text} onChange={(e) => updateImpact({ benefits: arr.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)) })} placeholder="Texto" />
                    </div>
                  ))}
                </Group>

                {config.impact!.style !== 'violet' && (
                <Group title="Ingredientes o características">
                  <Text label="Título" value={config.impact!.ingredientsTitle} onChange={(v) => updateImpact({ ingredientsTitle: v })} />
                  <Text label="Subtítulo" value={config.impact!.ingredientsSubtitle} onChange={(v) => updateImpact({ ingredientsSubtitle: v })} />
                  {config.impact!.ingredients.map((x, i, arr) => (
                    <div key={i} className="rounded-lg border border-slate-200 p-2 space-y-1.5 bg-slate-50/60">
                      <div className="flex items-center gap-2">
                        {x.image ? <img src={x.image} alt="" className="w-10 h-10 rounded-full object-cover" /> : <span className="w-10 h-10 rounded-full bg-slate-200" />}
                        <input className={inputCls} value={x.name} onChange={(e) => updateImpact({ ingredients: arr.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} placeholder="Nombre" />
                        <RowTools onRemove={() => updateImpact({ ingredients: arr.filter((_, j) => j !== i) })} />
                      </div>
                      <input className={inputCls} value={x.text} onChange={(e) => updateImpact({ ingredients: arr.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)) })} placeholder="Para qué sirve" />
                    </div>
                  ))}
                  <p className="text-[11px] text-slate-500">Si borras todos, la sección no aparece.</p>
                </Group>
                )}

                {isDrops && (
                  <>
                    <Group title="Bloque del producto">
                      <Text label="Título" value={config.impact!.spotlightTitle} onChange={(v) => updateImpact({ spotlightTitle: v })} placeholder="Realza tu figura de forma **natural**" />
                      <Text label="3 beneficios cortos (uno por línea)" value={config.impact!.heroBullets.join('\n')} onChange={(v) => updateImpact({ heroBullets: v.split('\n').slice(0, 3) })} multiline />
                      <p className="text-[11px] text-slate-500">Va con la foto principal del producto, debajo de la portada. Déjalo vacío para no mostrarlo.</p>
                    </Group>
                    <Group title="Rutina semana a semana">
                      <Text label="Título" value={routine.title} onChange={(v) => setRoutine({ title: v })} />
                      <Text label="Texto" value={routine.text} onChange={(v) => setRoutine({ text: v })} multiline />
                      <Text label="Título de la tabla" value={routine.weeksTitle} onChange={(v) => setRoutine({ weeksTitle: v })} />
                      {routine.weeks.map((w, i, arr) => (
                        <div key={i} className="flex items-start gap-1.5">
                          <input className={`${inputCls} w-28`} value={w.label} onChange={(e) => setRoutine({ weeks: arr.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)) })} placeholder="Semana 1" />
                          <input className={inputCls} value={w.text} onChange={(e) => setRoutine({ weeks: arr.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)) })} placeholder="Qué observar" />
                          <RowTools onRemove={() => setRoutine({ weeks: arr.filter((_, j) => j !== i) })} />
                        </div>
                      ))}
                      <button type="button" onClick={() => setRoutine({ weeks: [...routine.weeks, { label: `Semana ${routine.weeks.length + 1}`, text: '' }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir fila</button>
                      <p className="text-[11px] text-slate-500">La foto se cambia en Imágenes. Sin filas ni título, la sección no se muestra.</p>
                    </Group>
                    <Group title="Cómo usarlo">
                      <Text label="Título" value={howTo.title} onChange={(v) => setHowTo({ title: v })} />
                      {howTo.steps.map((x, i, arr) => (
                        <div key={i} className="rounded-lg border border-slate-200 p-2 space-y-1.5 bg-slate-50/60">
                          <div className="flex items-center gap-1.5">
                            <input className={inputCls} value={x.title} onChange={(e) => setHowTo({ steps: arr.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)) })} placeholder={`Paso ${i + 1}`} />
                            <RowTools onUp={i ? () => setHowTo({ steps: move(arr, i, -1) }) : undefined} onDown={i < arr.length - 1 ? () => setHowTo({ steps: move(arr, i, 1) }) : undefined} onRemove={() => setHowTo({ steps: arr.filter((_, j) => j !== i) })} />
                          </div>
                          <input className={inputCls} value={x.text} onChange={(e) => setHowTo({ steps: arr.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)) })} placeholder="Explicación corta" />
                        </div>
                      ))}
                      <button type="button" onClick={() => setHowTo({ steps: [...howTo.steps, { title: '', text: '' }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir paso</button>
                    </Group>
                  </>
                )}

                <Group title="Paquetes">
                  <Text label="Título" value={config.impact!.packagesTitle} onChange={(v) => updateImpact({ packagesTitle: v })} />
                  <Text label="Subtítulo" value={config.impact!.packagesSubtitle} onChange={(v) => updateImpact({ packagesSubtitle: v })} />
                  {config.combos.map((c) => {
                    const cur = config.impact!.packBullets.find((p) => p.units === c.units)?.bullets || [];
                    return (
                      <Text
                        key={c.id}
                        label={`Puntos de “${c.name}” (uno por línea)`}
                        value={cur.join('\n')}
                        multiline
                        onChange={(v) => {
                          const rest = config.impact!.packBullets.filter((p) => p.units !== c.units);
                          updateImpact({ packBullets: [...rest, { units: c.units, bullets: v.split('\n').slice(0, 3) }] });
                        }}
                      />
                    );
                  })}
                  <p className="text-[11px] text-slate-500">Los precios y la etiqueta “Más vendido” se cambian en la pestaña Ofertas.</p>
                </Group>

                <Group title="Preguntas y cierre">
                  <Text label="Título de preguntas frecuentes" value={config.impact!.faqTitle} onChange={(v) => updateImpact({ faqTitle: v })} />
                  <Text label="Título final" value={config.impact!.finalTitle} onChange={(v) => updateImpact({ finalTitle: v })} />
                  <Text label="Texto final" value={config.impact!.finalText} onChange={(v) => updateImpact({ finalText: v })} multiline />
                  <Text label="Sello del cierre" value={config.impact!.finalBadge} onChange={(v) => updateImpact({ finalBadge: v })} placeholder="Oferta de hoy" />
                </Group>
              </>
            )}

            {tab === 'content' && !isImpact && (
              <>
                <p className="text-[11px] text-slate-500 px-1">Consejo: escribe <code>**palabra**</code> en un título para destacarla.</p>
                <Group title="Encabezado y caja de compra" defaultOpen>
                  <Text label="Marca o tienda (arriba a la izquierda)" value={s.brandName} onChange={(v) => updateSales({ brandName: v })} />
                  <Text label="Nombre del producto" value={config.productName} onChange={(v) => update({ productName: v, title: v })} />
                  <Text label="Etiqueta bajo el nombre" value={s.eyebrow} onChange={(v) => updateSales({ eyebrow: v })} />
                  <Text label="Descripción corta" value={config.subheadline} onChange={(v) => update({ subheadline: v })} multiline />
                  <Text label="Texto del botón" value={s.ctaText} onChange={(v) => updateSales({ ctaText: v })} />
                  <Text label="Barra superior" value={config.urgencyText} onChange={(v) => update({ urgencyText: v })} />
                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1">Ventajas en chips</span>
                    <div className="space-y-2">
                      {(s.featureChips || []).map((c, i, arr) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <IconSelect value={c.icon} onChange={(v) => updateSales({ featureChips: arr.map((x, j) => (j === i ? { ...x, icon: v } : x)) })} />
                          <input className={inputCls} value={c.text} onChange={(e) => updateSales({ featureChips: arr.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
                          <RowTools onRemove={() => updateSales({ featureChips: arr.filter((_, j) => j !== i) })} />
                        </div>
                      ))}
                      {(s.featureChips || []).length < 4 && (
                        <button type="button" onClick={() => updateSales({ featureChips: [...(s.featureChips || []), { icon: 'Sparkles', text: '' }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir</button>
                      )}
                    </div>
                  </div>
                  <Text label="Detalles del producto (desplegable)" value={s.productDetails} onChange={(v) => updateSales({ productDetails: v })} multiline />
                  <Text label="Envío y pago (desplegable)" value={s.shippingInfo} onChange={(v) => updateSales({ shippingInfo: v })} multiline />
                  <Text label="WhatsApp" value={config.whatsappNumber} onChange={(v) => update({ whatsappNumber: v })} placeholder="+57 300 000 0000" />
                  <label className="text-sm text-slate-700 flex items-start gap-2">
                    <input type="checkbox" className="mt-1" checked={config.whatsappRedirect !== false} onChange={(e) => update({ whatsappRedirect: e.target.checked })} />
                    <span>
                      Al terminar el pedido, llevar al cliente a WhatsApp con sus datos
                      <span className="block text-xs text-slate-500">Se abre un chat con este número y el mensaje del pedido ya escrito.</span>
                    </span>
                  </label>
                </Group>

                <Group title="Pasos">
                  <Text label="Título de la sección" value={config.headline} onChange={(v) => update({ headline: v })} />
                  <Text label="Subtítulo" value={s.solutionText} onChange={(v) => updateSales({ solutionText: v })} multiline />
                  <Text label="Texto sobre la imagen" value={s.howItWorksTitle} onChange={(v) => updateSales({ howItWorksTitle: v })} />
                  {s.howItWorks.map((st, i, arr) => (
                    <div key={i} className="rounded-lg border border-slate-200 p-3 space-y-2 bg-slate-50/60">
                      <div className="flex items-center justify-between"><span className="text-xs font-semibold">Paso {i + 1}</span><RowTools onUp={i ? () => updateSales({ howItWorks: move(arr, i, -1) }) : undefined} onDown={i < arr.length - 1 ? () => updateSales({ howItWorks: move(arr, i, 1) }) : undefined} onRemove={() => updateSales({ howItWorks: arr.filter((_, j) => j !== i) })} /></div>
                      <input className={inputCls} value={st.title} onChange={(e) => updateSales({ howItWorks: arr.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} placeholder="Título" />
                      <textarea className={`${inputCls} min-h-[56px]`} value={st.text} onChange={(e) => updateSales({ howItWorks: arr.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} placeholder="Texto" />
                    </div>
                  ))}
                  <button type="button" onClick={() => updateSales({ howItWorks: [...s.howItWorks, { title: '', text: '' }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir paso</button>
                </Group>

                <Group title="Problema y solución">
                  <Text label="Pregunta (sobre la imagen)" value={s.painTitle} onChange={(v) => updateSales({ painTitle: v })} />
                  <Text label="Etiquetas de problema (separadas por coma)" value={(s.painTags || []).join(', ')} onChange={(v) => updateSales({ painTags: v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 3) })} />
                  <Text label="Problemas (uno por línea)" multiline value={s.painPoints.map((p) => p.title).join('\n')} onChange={(v) => updateSales({ painPoints: v.split('\n').map((t, i) => ({ icon: s.painPoints[i]?.icon || 'AlertTriangle', title: t, text: s.painPoints[i]?.text || '' })) })} />
                  {s.benefitBlocks[0] && (
                    <>
                      <Text label="Título de la solución" value={s.benefitBlocks[0].title} onChange={(v) => updateSales({ benefitBlocks: s.benefitBlocks.map((b, j) => (j === 0 ? { ...b, title: v } : b)) })} />
                      <Text label="Texto de la solución" multiline value={s.benefitBlocks[0].text} onChange={(v) => updateSales({ benefitBlocks: s.benefitBlocks.map((b, j) => (j === 0 ? { ...b, text: v } : b)) })} />
                      <Text label="Puntos (uno por línea)" multiline value={s.benefitBlocks[0].bullets.join('\n')} onChange={(v) => updateSales({ benefitBlocks: s.benefitBlocks.map((b, j) => (j === 0 ? { ...b, bullets: v.split('\n') } : b)) })} />
                    </>
                  )}
                </Group>

                <Group title="Franja de datos">
                  <Text label="Título" value={s.solutionTitle} onChange={(v) => updateSales({ solutionTitle: v })} />
                  {s.stats.map((st, i, arr) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <input className={`${inputCls} w-28`} value={st.value} onChange={(e) => updateSales({ stats: arr.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} placeholder="30 días" />
                      <input className={inputCls} value={st.label} onChange={(e) => updateSales({ stats: arr.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} placeholder="de garantía" />
                      <RowTools onRemove={() => updateSales({ stats: arr.filter((_, j) => j !== i) })} />
                    </div>
                  ))}
                  <button type="button" onClick={() => updateSales({ stats: [...s.stats, { value: '', label: '' }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir dato</button>
                  <p className="text-[11px] text-slate-500">Usa datos reales de tu oferta (garantía, tiempo de entrega). No pongas cifras de clientes que no puedas demostrar.</p>
                </Group>

                <Group title="Bloques de beneficio">
                  {s.benefitBlocks.slice(1).map((b, k) => {
                    const i = k + 1;
                    const set = (patch: Partial<typeof b>) => updateSales({ benefitBlocks: s.benefitBlocks.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                    return (
                      <div key={i} className="rounded-lg border border-slate-200 p-3 space-y-2 bg-slate-50/60">
                        <div className="flex items-center justify-between"><span className="text-xs font-semibold">Bloque {k + 1}</span><RowTools onRemove={() => updateSales({ benefitBlocks: s.benefitBlocks.filter((_, j) => j !== i) })} /></div>
                        <input className={inputCls} value={b.title} onChange={(e) => set({ title: e.target.value })} placeholder="Título" />
                        <textarea className={`${inputCls} min-h-[56px]`} value={b.text} onChange={(e) => set({ text: e.target.value })} placeholder="Texto" />
                        <textarea className={`${inputCls} min-h-[56px]`} value={b.bullets.join('\n')} onChange={(e) => set({ bullets: e.target.value.split('\n') })} placeholder="Puntos (uno por línea)" />
                      </div>
                    );
                  })}
                  <button type="button" onClick={() => updateSales({ benefitBlocks: [...s.benefitBlocks, { title: '', text: '', bullets: [] }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir bloque</button>
                </Group>

                <Group title="Producto en el centro (4 ventajas)">
                  {config.benefits.map((b, i, arr) => {
                    const set = (patch: Partial<BenefitItem>) => update({ benefits: arr.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                    return (
                      <div key={b.id} className="rounded-lg border border-slate-200 p-3 space-y-2 bg-slate-50/60">
                        <div className="flex items-center gap-1.5">
                          <IconSelect value={b.icon} onChange={(v) => set({ icon: v })} />
                          <input className={inputCls} value={b.title} onChange={(e) => set({ title: e.target.value })} placeholder="Título" />
                          <RowTools onRemove={() => update({ benefits: arr.filter((_, j) => j !== i) })} />
                        </div>
                        <textarea className={`${inputCls} min-h-[48px]`} value={b.description} onChange={(e) => set({ description: e.target.value })} placeholder="Descripción" />
                      </div>
                    );
                  })}
                  {config.benefits.length < 4 && (
                    <button type="button" onClick={() => update({ benefits: [...config.benefits, { id: uid('b'), icon: 'Sparkles', title: '', description: '' }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir ventaja</button>
                  )}
                </Group>

                <Group title="Comparación">
                  <Text label="Título" value={s.comparisonTitle} onChange={(v) => updateSales({ comparisonTitle: v })} />
                  {s.comparison.map((r, i, arr) => (
                    <div key={i} className="rounded-lg border border-slate-200 p-2 space-y-1.5 bg-slate-50/60">
                      <div className="flex items-center gap-1.5">
                        <input className={inputCls} value={r.feature} onChange={(e) => updateSales({ comparison: arr.map((x, j) => (j === i ? { ...x, feature: e.target.value } : x)) })} placeholder="Característica" />
                        <RowTools onRemove={() => updateSales({ comparison: arr.filter((_, j) => j !== i) })} />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input className={inputCls} value={r.us} onChange={(e) => updateSales({ comparison: arr.map((x, j) => (j === i ? { ...x, us: e.target.value } : x)) })} placeholder="Nosotros" />
                        <input className={inputCls} value={r.others} onChange={(e) => updateSales({ comparison: arr.map((x, j) => (j === i ? { ...x, others: e.target.value } : x)) })} placeholder="Otros" />
                      </div>
                    </div>
                  ))}
                  <button type="button" onClick={() => updateSales({ comparison: [...s.comparison, { feature: '', us: '', others: '' }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir fila</button>
                </Group>

                <Group title="Cierre">
                  <Text label="Título final" value={s.finalCtaTitle} onChange={(v) => updateSales({ finalCtaTitle: v })} />
                  <Text label="Texto final" value={s.finalCtaText} onChange={(v) => updateSales({ finalCtaText: v })} multiline />
                </Group>
              </>
            )}

            {tab === 'offers' && (
              <>
                <Group title="Después de comprar" defaultOpen>
                  <p className="text-[11px] text-slate-500">Lo que ve el cliente al terminar su pedido.</p>
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      [true, 'Llevarlo a WhatsApp', 'Se abre tu WhatsApp con los datos del pedido ya escritos; el cliente solo toca Enviar.'],
                      [false, 'Mensaje de gracias', 'Ve un mensaje de agradecimiento en la misma página.'],
                    ] as const).map(([v, name, text]) => {
                      const on = (config.whatsappRedirect !== false) === v;
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => update({ whatsappRedirect: v })}
                          className={`text-left rounded-lg border p-2.5 text-xs ${on ? 'border-slate-900 ring-2 ring-slate-900/10' : 'border-slate-200 hover:border-slate-300'}`}
                        >
                          <strong className="block text-slate-900">{name}</strong>
                          <span className="text-slate-500">{text}</span>
                        </button>
                      );
                    })}
                  </div>
                  <Text label="Tu WhatsApp" value={config.whatsappNumber} onChange={(v) => update({ whatsappNumber: v })} placeholder="+57 300 000 0000" />
                  {config.whatsappRedirect !== false && !(config.whatsappNumber || '').replace(/\D/g, '') && (
                    <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-2.5 py-2">Escribe tu número de WhatsApp: sin él, el cliente verá el mensaje de gracias.</p>
                  )}
                  {config.whatsappRedirect === false && (
                    <>
                      <Text label="Título" value={config.thankYou?.title ?? DEFAULT_THANK_YOU.title} onChange={(v) => update({ thankYou: { ...config.thankYou, title: v } })} />
                      <Text
                        label="Mensaje"
                        value={config.thankYou?.text ?? DEFAULT_THANK_YOU.text}
                        onChange={(v) => update({ thankYou: { ...config.thankYou, text: v } })}
                        multiline
                        hint="Puedes usar {nombre}, {pedido}, {total} y {telefono}: se llenan con los datos de cada pedido."
                      />
                      <label className="text-sm text-slate-700 flex items-start gap-2">
                        <input type="checkbox" className="mt-1" checked={config.thankYou?.whatsappButton !== false} onChange={(e) => update({ thankYou: { ...config.thankYou, whatsappButton: e.target.checked } })} />
                        <span>
                          Mostrar el botón «Escríbenos por WhatsApp»
                          <span className="block text-xs text-slate-500">Para que el cliente pueda escribirte si quiere (necesita tu número).</span>
                        </span>
                      </label>
                    </>
                  )}
                </Group>
                <Group title="Ofertas" defaultOpen>
                  <Field label={`Precio normal por unidad (${config.currency}, opcional)`} hint="Se muestra tachado. Déjalo vacío si no hay descuento.">
                    <input className={inputCls} inputMode="numeric" value={unitDraft} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setUnitDraft(v); commitOffers(offerDrafts, v); }} />
                  </Field>
                  <div className="space-y-2">
                    {offerDrafts.map((o, i) => (
                      <div key={i} className="rounded-lg border border-slate-200 p-3 bg-slate-50/60 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            <label className="text-xs font-semibold inline-flex items-center gap-1.5" title="Lleva la etiqueta resaltada con el color principal">
                              <input type="radio" name="popular" checked={o.popular} onChange={() => commitOffers(offerDrafts.map((x, j) => ({ ...x, popular: j === i })))} className="accent-slate-900" />
                              Destacada
                            </label>
                            <label className="text-xs font-semibold inline-flex items-center gap-1.5" title="Esta oferta aparece marcada cuando el cliente abre la página">
                              <input type="radio" name="selected" checked={o.selected} onChange={() => commitOffers(offerDrafts.map((x, j) => ({ ...x, selected: j === i })))} className="accent-slate-900" />
                              Seleccionada al abrir
                            </label>
                          </div>
                          <RowTools onRemove={offerDrafts.length > 1 ? () => commitOffers(offerDrafts.filter((_, j) => j !== i)) : undefined} />
                        </div>
                        <div className="grid grid-cols-[80px_1fr] gap-2">
                          <Field label="Unidades"><input className={inputCls} inputMode="numeric" value={o.units} onChange={(e) => commitOffers(offerDrafts.map((x, j) => (j === i ? { ...x, units: e.target.value.replace(/\D/g, '') } : x)))} /></Field>
                          <Field label={`Precio total (${config.currency})`}><input className={inputCls} inputMode="numeric" value={o.price} onChange={(e) => commitOffers(offerDrafts.map((x, j) => (j === i ? { ...x, price: e.target.value.replace(/\D/g, '') } : x)))} /></Field>
                        </div>
                        <Field label="Etiqueta (opcional)"><input className={inputCls} value={o.label} placeholder="Ej. Más vendido" onChange={(e) => commitOffers(offerDrafts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /></Field>
                      </div>
                    ))}
                  </div>
                  <button type="button" onClick={() => { const last = Number(offerDrafts[offerDrafts.length - 1]?.units) || 0; setOfferDrafts([...offerDrafts, { units: last ? String(last * 2) : '', price: '', label: '', popular: false, selected: false }]); }} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir oferta</button>
                  <p className="text-[11px] text-slate-500">
                    La oferta con menos unidades es la compra mínima y su precio aparece arriba. Si no marcas ninguna como &quot;Seleccionada al abrir&quot;, se selecciona la destacada.
                  </p>
                </Group>
                <Group title="Oferta extra en el formulario" defaultOpen>
                  <label className="text-sm text-slate-700 flex items-start gap-2">
                    <input type="checkbox" className="mt-1" checked={extra.enabled} onChange={(e) => setExtra({ enabled: e.target.checked })} />
                    <span>
                      Ofrecer más unidades antes de enviar el pedido
                      <span className="block text-xs text-slate-500">Sale una casilla justo encima del botón. El cliente la marca si quiere y el total se actualiza.</span>
                    </span>
                  </label>
                  {extra.enabled && (
                    <>
                      <div className="grid grid-cols-[110px_1fr] gap-2">
                        <Field label="Unidades extra">
                          <input className={inputCls} inputMode="numeric" value={String(extra.units || '')} onChange={(e) => setExtra({ units: Math.min(MAX_EXTRA_UNITS, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
                        </Field>
                        <Field label={`Precio de esas unidades (${config.currency})`}>
                          <input className={inputCls} inputMode="numeric" value={String(extra.price || '')} onChange={(e) => setExtra({ price: Number(e.target.value.replace(/\D/g, '').slice(0, 9)) || 0 })} />
                        </Field>
                      </div>
                      <Text label="Texto (opcional)" value={extra.text || ''} onChange={(v) => setExtra({ text: v.slice(0, 80) })} placeholder={extraTitle({ units: extra.units || 1 })} />
                      {(!extra.units || !extra.price) && <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-2.5 py-2">Escribe las unidades y el precio: hasta entonces la casilla no sale.</p>}
                      {extra.units > 0 && extra.price > 0 && extraHidden.length > 0 && (
                        <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-2.5 py-2">
                          {extraHidden.length === config.combos.length ? 'La casilla no sale con ninguna oferta' : `La casilla no sale con ${extraHidden.map((c) => `«${c.name}»`).join(', ')}`}: otra de tus ofertas ya da esas unidades por lo mismo o menos. Baja el precio extra si quieres que salga.
                        </p>
                      )}
                      {extraDear && <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-2.5 py-2">Cada unidad extra cuesta lo mismo o más que en tu oferta más pequeña: el cliente no verá ningún ahorro.</p>}
                      <p className="text-[11px] text-slate-500">En Analíticas ves cuántos clientes la aceptan. El pedido llega con las unidades y el total ya sumados.</p>
                    </>
                  )}
                </Group>
                <Group title="Contador de oferta" defaultOpen>
                  <label className="text-sm text-slate-700 flex items-center gap-2">
                    <input type="checkbox" checked={countdown.enabled} onChange={(e) => update({ countdown: { ...countdown, enabled: e.target.checked } })} />
                    Mostrar contador regresivo
                  </label>
                  {countdown.enabled && (
                    <>
                      <Field label="Cómo funciona">
                        <select className={inputCls} value={countdown.mode} onChange={(e) => update({ countdown: { ...countdown, mode: e.target.value as 'daily' | 'visitor' } })}>
                          <option value="daily">Termina cada día a medianoche y vuelve a empezar</option>
                          <option value="visitor">Dura unas horas por visitante y vuelve a empezar</option>
                        </select>
                      </Field>
                      {countdown.mode === 'visitor' && (
                        <Field label="Horas" hint="Se cuenta desde la primera visita de cada persona. Recargar la página no lo reinicia; al terminar, empieza otra vez.">
                          <input className={inputCls} inputMode="numeric" value={String(countdown.hours || '')} onChange={(e) => update({ countdown: { ...countdown, hours: Math.min(168, Number(e.target.value.replace(/\D/g, '')) || 0) } })} />
                        </Field>
                      )}
                      <Text label="Texto sobre el contador" value={countdown.text} onChange={(v) => update({ countdown: { ...countdown, text: v } })} placeholder="🔥 Oferta por tiempo limitado. Termina en:" />
                      <p className="text-[11px] text-slate-500">Aparece junto a las ofertas y en el formulario de pedido.</p>
                    </>
                  )}
                </Group>
                <Group title="Envío y garantía" defaultOpen>
                  <Text label="Texto de envío" value={config.shippingCostText} onChange={(v) => update({ shippingCostText: v })} placeholder="Envío gratis" />
                  <Field label="Días de garantía"><input className={inputCls} inputMode="numeric" value={String(config.guaranteeDays || '')} onChange={(e) => update({ guaranteeDays: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
                  <Text label="Texto de la garantía" value={config.guaranteeText} onChange={(v) => update({ guaranteeText: v })} multiline />
                </Group>
              </>
            )}

            {tab === 'images' && (
              <>
                <p className="text-[11px] text-slate-500 px-1">“Generar con IA” usa tu proveedor de imágenes configurado (ahora nano-banana) con la foto principal como referencia.</p>
                {isImpact && (
                  <Group title="Fotos de Impacto Premium" defaultOpen>
                    <ImageSlot
                      label={config.impact!.style === 'violet' ? 'Fondo de la portada' : 'Portada'}
                      src={config.impact!.heroImage}
                      onChange={(v) => updateImpact({ heroImage: v })}
                      aspect={heroAspect(config.impact!.style)}
                      aiPrompt={config.impact!.heroImagePrompt || 'a confident person of the target audience on the left, the product big on the right on a dark pedestal, dramatic colored rim light, dark background'}
                      generate={generateImage}
                    />
                    {config.combos.map((c) => (
                      <ImageSlot
                        key={c.id}
                        label={`Paquete: ${c.name}`}
                        src={config.impact!.packImages?.[String(c.units)]}
                        onChange={(v) => updateImpact({ packImages: { ...(config.impact!.packImages || {}), [String(c.units)]: v || '' } })}
                        aspect="1:1"
                        aiPrompt={`exactly ${c.units} identical units of the product grouped together, ${config.impact!.packImagePrompt || 'dark stone pedestal, dramatic rim light'}`}
                        generate={generateImage}
                      />
                    ))}
                    {(config.impact!.style === 'violet' ? [] : config.impact!.ingredients).map((x, i, arr) => (
                      <ImageSlot
                        key={i}
                        label={`Ingrediente: ${x.name}`}
                        src={x.image}
                        onChange={(v) => updateImpact({ ingredients: arr.map((y, j) => (j === i ? { ...y, image: v } : y)) })}
                        aspect="1:1"
                      />
                    ))}
                    {isDrops && (
                      <>
                        <ImageSlot
                          label="Rutina semana a semana"
                          src={routine.image}
                          onChange={(v) => setRoutine({ image: v })}
                          aspect="3:4"
                          aiPrompt={routine.imagePrompt || 'a real person of the target audience in her daily routine, natural light, confident, vertical photo'}
                          generate={generateImage}
                        />
                        <ImageSlot
                          label="Cómo usarlo"
                          src={howTo.image}
                          onChange={(v) => setHowTo({ image: v })}
                          aspect="3:4"
                          aiPrompt={howTo.imagePrompt || 'close-up of the product being used, a drop falling from the dropper, dark background, no text'}
                          generate={generateImage}
                        />
                      </>
                    )}
                  </Group>
                )}
                <Group title="Foto principal y galería" defaultOpen>
                  <ImageSlot label="Foto principal del producto" src={config.mainImage} onChange={(v) => v && update({ mainImage: v })} />
                  {(config.galleryImages || []).map((g, i, arr) => (
                    <div key={i} className="flex items-center gap-2">
                      <img src={g} alt="" className="w-14 h-14 rounded-lg object-cover bg-slate-100" />
                      <span className="flex-1 text-xs text-slate-600">Galería {i + 1}</span>
                      <RowTools onUp={i ? () => update({ galleryImages: move(arr, i, -1) }) : undefined} onDown={i < arr.length - 1 ? () => update({ galleryImages: move(arr, i, 1) }) : undefined} onRemove={() => update({ galleryImages: arr.filter((_, j) => j !== i) })} />
                    </div>
                  ))}
                  <ImageSlot label="Añadir a la galería" onChange={(v) => v && update({ galleryImages: [...(config.galleryImages || []), v] })} aspect="1:1" aiPrompt="the product on a clean surface, soft natural light, premium e-commerce photo" generate={generateImage} />
                </Group>
                {(config.imageSections || []).length > 0 && (
                  <Group title={`Secciones de imagen${config.artConcept?.name ? ` · ${config.artConcept.name}` : ''}`} defaultOpen>
                    <p className="text-[11px] text-slate-500">La página muestra estas piezas en orden. Puedes cambiar la instrucción y volver a dibujar una, subir la tuya o quitarla.</p>
                    {(config.imageSections || []).map((x, i, arr) => (
                      <div key={x.id} className="space-y-1">
                        <ImageSlot
                          label={`${i + 1}. ${x.alt || x.kind}`}
                          src={x.image}
                          onChange={(v) => updateSection(x.id, { image: v })}
                          aspect={x.aspect}
                          aiPrompt={x.prompt}
                          generate={x.useReviewImages ? undefined : generateDesign}
                        />
                        <div className="flex justify-end">
                          <RowTools
                            onUp={i ? () => update({ imageSections: move(arr, i, -1) }) : undefined}
                            onDown={i < arr.length - 1 ? () => update({ imageSections: move(arr, i, 1) }) : undefined}
                            onRemove={() => update({ imageSections: arr.filter((_, j) => j !== i) })}
                          />
                        </div>
                      </div>
                    ))}
                  </Group>
                )}
                <Group title="Imágenes de las secciones" defaultOpen>
                  <ImageSlot label="Sección de pasos" src={s.solutionImage} onChange={(v) => updateSales({ solutionImage: v })} aspect="4:3" aiPrompt="a person using the product in an everyday moment, warm realistic lifestyle photo" generate={generateImage} />
                  <ImageSlot label="Tarjeta de problema" src={s.painImage} onChange={(v) => updateSales({ painImage: v })} aspect="3:4" aiPrompt="close-up of the product in use, natural light" generate={generateImage} />
                  {s.benefitBlocks.slice(1).map((b, k) => (
                    <ImageSlot
                      key={k}
                      label={`Bloque de beneficio ${k + 1}`}
                      src={b.image}
                      onChange={(v) => updateSales({ benefitBlocks: s.benefitBlocks.map((x, j) => (j === k + 1 ? { ...x, image: v } : x)) })}
                      aspect="4:3"
                      aiPrompt={`scene that shows: ${b.title.replace(/\*\*/g, '')}`}
                      generate={generateImage}
                    />
                  ))}
                </Group>
              </>
            )}

            {tab === 'reviews' && (
              <Group title="Reseñas de clientes" defaultOpen>
                <p className="text-[11px] text-slate-500">Añade solo reseñas reales. Toca el círculo para subir la foto del cliente (si no hay foto, sale la inicial). Las estrellas de arriba se calculan con estas reseñas; si no hay ninguna, no se muestran.</p>
                {config.reviews.map((r, i, arr) => {
                  const set = (patch: Partial<ReviewItem>) => update({ reviews: arr.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                  return (
                    <div key={r.id} className="rounded-lg border border-slate-200 p-3 space-y-2 bg-slate-50/60">
                      <div className="flex items-center gap-1.5">
                        <AvatarPicker src={r.avatar} name={r.author} onChange={(v) => set({ avatar: v })} />
                        <input className={inputCls} value={r.author} onChange={(e) => set({ author: e.target.value })} placeholder="Nombre" />
                        <RowTools onRemove={() => update({ reviews: arr.filter((_, j) => j !== i) })} />
                      </div>
                      <div className="flex items-center gap-2">
                        <input className={inputCls} value={r.location} onChange={(e) => set({ location: e.target.value })} placeholder="Ciudad" />
                        <div className="flex">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button key={n} type="button" onClick={() => set({ rating: n })} aria-label={`${n} estrellas`}>
                              <Star className={`w-5 h-5 ${n <= r.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                            </button>
                          ))}
                        </div>
                      </div>
                      <textarea className={`${inputCls} min-h-[64px]`} value={r.comment} onChange={(e) => set({ comment: e.target.value })} placeholder="Comentario del cliente" />
                      <label className="text-xs text-slate-600 inline-flex items-center gap-1.5">
                        <input type="checkbox" checked={r.verifiedPurchase} onChange={(e) => set({ verifiedPurchase: e.target.checked })} /> Compra verificada
                      </label>
                    </div>
                  );
                })}
                <button type="button" onClick={() => update({ reviews: [...config.reviews, { id: uid('rev'), author: '', location: '', rating: 5, comment: '', verifiedPurchase: true, date: new Date().toISOString().slice(0, 10) }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir reseña</button>
              </Group>
            )}

            {tab === 'faq' && (
              <Group title="Preguntas frecuentes" defaultOpen>
                {config.faqs.map((f, i, arr) => {
                  const set = (patch: Partial<FAQItem>) => update({ faqs: arr.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                  return (
                    <div key={f.id} className="rounded-lg border border-slate-200 p-3 space-y-2 bg-slate-50/60">
                      <div className="flex items-center gap-1.5">
                        <input className={inputCls} value={f.question} onChange={(e) => set({ question: e.target.value })} placeholder="Pregunta" />
                        <RowTools onUp={i ? () => update({ faqs: move(arr, i, -1) }) : undefined} onDown={i < arr.length - 1 ? () => update({ faqs: move(arr, i, 1) }) : undefined} onRemove={() => update({ faqs: arr.filter((_, j) => j !== i) })} />
                      </div>
                      <textarea className={`${inputCls} min-h-[64px]`} value={f.answer} onChange={(e) => set({ answer: e.target.value })} placeholder="Respuesta" />
                    </div>
                  );
                })}
                <button type="button" onClick={() => update({ faqs: [...config.faqs, { id: uid('faq'), question: '', answer: '' }] })} className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Añadir pregunta</button>
              </Group>
            )}

            {tab === 'design' && (
              <>
                <Group title="Paletas rápidas" defaultOpen>
                  <div className="grid grid-cols-5 gap-2">
                    {PALETTES.map((p) => (
                      <button key={p.name} type="button" onClick={() => updateDesign({ ...p.d, custom: true })} className="rounded-lg border border-slate-200 p-1.5 hover:border-slate-400 text-[10.5px] font-medium text-slate-600">
                        <span className="flex h-6 rounded overflow-hidden mb-1">
                          {[p.d.primary, p.d.accent, p.d.dark, p.d.light].map((c) => (<span key={c} className="flex-1" style={{ background: c }} />))}
                        </span>
                        {p.name}
                      </button>
                    ))}
                  </div>
                </Group>
                <Group title="Colores" defaultOpen>
                  {isImpact && (
                    <p className="text-[11px] text-slate-500">
                      En este estilo eliges el color de los botones y el de acento. El fondo lo pone el estilo.
                      {d.custom && (
                        <>
                          {' '}
                          <button type="button" onClick={() => updateDesign({ custom: false })} className="font-semibold text-slate-700 underline">
                            Volver a los colores del estilo
                          </button>
                        </>
                      )}
                    </p>
                  )}
                  {(isImpact
                    ? ([
                        ['primary', 'Botones y palabras resaltadas'],
                        ['accent', 'Acento (brillos y degradados)'],
                      ] as const)
                    : ([
                        ['primary', 'Botón principal'],
                        ['accent', 'Acento (etiquetas)'],
                        ['dark', 'Texto y franja oscura'],
                        ['light', 'Fondo suave'],
                      ] as const)
                  ).map(([k, l]) => (
                    <Field key={k} label={l}>
                      <div className="flex items-center gap-2">
                        <input type="color" value={d[k]} onChange={(e) => updateDesign({ [k]: e.target.value, custom: true } as Partial<LandingDesign>)} className="w-10 h-10 rounded-lg border border-slate-300 bg-white p-0.5" />
                        <input className={inputCls} value={d[k]} onChange={(e) => /^#[0-9a-f]{0,6}$/i.test(e.target.value) && updateDesign({ [k]: e.target.value, custom: true } as Partial<LandingDesign>)} />
                      </div>
                    </Field>
                  ))}
                  <Field label="Estilo de los títulos">
                    <select className={inputCls} value={d.vibe} onChange={(e) => updateDesign({ vibe: e.target.value as LandingDesign['vibe'] })}>
                      <option value="bold">Moderno</option>
                      <option value="fresh">Fresco</option>
                      <option value="tech">Tecnológico</option>
                      <option value="warm">Cálido (serif)</option>
                      <option value="luxury">Elegante (serif)</option>
                    </select>
                  </Field>
                </Group>
                <Group title="Opciones">
                  <label className="text-sm text-slate-700 flex items-center gap-2">
                    <input type="checkbox" checked={config.enableStickyBar !== false} onChange={(e) => update({ enableStickyBar: e.target.checked })} /> Barra fija de compra en móvil
                  </label>
                </Group>
              </>
            )}

            {tab === 'seo' && (
              <>
              <Group title="Píxeles de esta landing" defaultOpen>
                <LandingPixels landing={config} onChange={update} />
              </Group>
              <Group title="Buscadores y enlace" defaultOpen>
                <Text label="Título para Google" value={config.seoTitle} onChange={(v) => update({ seoTitle: v })} />
                <Text label="Descripción para Google" value={config.seoDescription} onChange={(v) => update({ seoDescription: v })} multiline />
                <Field label="Enlace público">
                  <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2 break-all">{ownDomain && config.slug ? `https://${ownDomain}/${config.slug}` : config.publishedUrl}</div>
                </Field>
              </Group>
              </>
            )}

            <div className="h-6" />
          </div>
        </aside>

        {/* Live preview */}
        <main className="hidden sm:flex flex-1 min-w-0 items-start justify-center overflow-hidden p-4">
          <div
            className={`h-full bg-white shadow-xl overflow-hidden transition-all ${device === 'mobile' ? 'w-[390px] rounded-[2rem] border-[10px] border-slate-900' : 'w-full rounded-xl border border-slate-200'}`}
          >
            <iframe ref={iframeRef} src={`/landings/preview/${config.id}`} title="Vista previa" className="w-full h-full" onLoad={postPreview} />
          </div>
        </main>
      </div>
    </div>
  );
}

// Sales video stats, counted on the public page (once per browser session each).
function VslStatsBox({ stats }: { stats?: VslStats }) {
  const views = stats?.views || 0;
  const shown = stats?.shown || 0;
  const clicks = stats?.clicks || 0;
  const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');
  const rows: [string, number, string][] = [
    ['Entraron al video', views, ''],
    ['Vieron el botón', shown, pct(shown, views)],
    ['Clic en el botón', clicks, pct(clicks, shown)],
  ];
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="text-xs font-semibold text-slate-700 mb-2">Estadísticas del video</p>
      <dl className="grid grid-cols-3 gap-2">
        {rows.map(([k, v, p]) => (
          <div key={k} className="rounded-lg bg-white px-2 py-1.5">
            <dt className="text-[10px] leading-tight text-slate-500">{k}</dt>
            <dd className="text-sm font-semibold text-slate-900 tabular-nums">{v.toLocaleString('es-CO')}</dd>
            {p && <dd className="text-[10px] text-slate-500 tabular-nums">{p}</dd>}
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[10px] text-slate-500">Cada persona cuenta una vez por visita. «Vieron el botón» es el % de los que entraron; «Clic» es el % de los que vieron el botón. Se actualiza al volver a abrir el editor.</p>
    </div>
  );
}
