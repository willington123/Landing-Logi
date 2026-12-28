// Meta Ads (Marketing API, read-only): connect a store's ad account and read spend + creatives per ad.
import { createHmac, timingSafeEqual } from 'crypto';
import { GRAPH_VERSION } from '@/lib/server/whatsapp';
import type { AdsConfig } from '@/lib/server/integrations';

const env = (k: string) => (process.env[k] || '').trim();
const GRAPH = () => `${env('META_GRAPH_URL') || 'https://graph.facebook.com'}/${GRAPH_VERSION}`;
export const ADS_SCOPE = 'ads_read';

export class AdsError extends Error {
  userFacing = true;
  constructor(
    message: string,
    public expired = false,
  ) {
    super(message);
  }
}

async function graph(path: string, token: string | null, params: Record<string, string> = {}) {
  const url = new URL(`${GRAPH()}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url.toString(), { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(20000), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error || {};
    // 190 = invalid/expired token; 200/10 = missing permission.
    if (e.code === 190) throw new AdsError('La conexión con Meta Ads venció o fue revocada. Vuelve a conectarla en Integraciones.', true);
    if (e.code === 200 || e.code === 10) throw new AdsError('Meta no dio permiso para leer esta cuenta publicitaria (ads_read).');
    if (e.code === 17 || e.code === 4 || e.code === 80004) throw new AdsError('Meta está limitando las consultas en este momento. Intenta en unos minutos.');
    throw new AdsError(e.error_user_msg || e.message || `Meta respondió HTTP ${res.status}`);
  }
  return data;
}

// ---------- connecting ----------

export const oauthAvailable = () => Boolean(env('META_APP_ID') && env('META_APP_SECRET'));

const stateSecret = () => `lp-ads:${env('AUTH_SECRET') || env('ADMIN_PASSWORD') || env('SUPABASE_SERVICE_ROLE_KEY')}`;
export function signState(orgId: string, uid: string) {
  const exp = Date.now() + 15 * 60000;
  const body = `${orgId}.${uid}.${exp}`;
  return `${Buffer.from(body).toString('base64url')}.${createHmac('sha256', stateSecret()).update(body).digest('base64url')}`;
}
export function checkState(state: string | null, orgId: string, uid: string): boolean {
  const [b, sig] = String(state || '').split('.');
  if (!b || !sig) return false;
  const body = Buffer.from(b, 'base64url').toString();
  const want = Buffer.from(createHmac('sha256', stateSecret()).update(body).digest('base64url'));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false;
  const [o, u, exp] = body.split('.');
  return o === orgId && u === uid && Number(exp) > Date.now();
}

export function oauthUrl(redirectUri: string, state: string, scope: string = ADS_SCOPE) {
  const u = new URL(`${env('META_OAUTH_URL') || 'https://www.facebook.com'}/${GRAPH_VERSION}/dialog/oauth`);
  u.searchParams.set('client_id', env('META_APP_ID'));
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  u.searchParams.set('scope', scope);
  u.searchParams.set('response_type', 'code');
  return u.toString();
}

// Code -> long-lived user token (about 60 days).
export async function exchangeCode(code: string, redirectUri: string): Promise<{ token: string; expiresAt: string | null }> {
  const short = await graph('oauth/access_token', null, { client_id: env('META_APP_ID'), client_secret: env('META_APP_SECRET'), redirect_uri: redirectUri, code });
  const long = await graph('oauth/access_token', null, {
    grant_type: 'fb_exchange_token',
    client_id: env('META_APP_ID'),
    client_secret: env('META_APP_SECRET'),
    fb_exchange_token: String(short.access_token),
  }).catch(() => short);
  const secs = Number(long.expires_in);
  return { token: String(long.access_token), expiresAt: secs > 0 ? new Date(Date.now() + secs * 1000).toISOString() : null };
}

export interface AdAccount {
  id: string; // numeric, without act_
  name: string;
  currency: string;
  active: boolean;
  business: { id: string; name: string } | null; // the portfolio (Business Manager) it belongs to
}

const toAccount = (a: any): AdAccount => ({
  id: String(a.account_id || String(a.id || '').replace(/^act_/, '')),
  name: String(a.name || a.account_id || ''),
  currency: String(a.currency || ''),
  active: Number(a.account_status) === 1,
  business: a.business?.id ? { id: String(a.business.id), name: String(a.business.name || '') } : null,
});

const ACCOUNT_FIELDS = 'account_id,name,currency,account_status';

async function readAdAccounts(token: string, fields: string): Promise<AdAccount[]> {
  const out: AdAccount[] = [];
  let after = '';
  for (let page = 0; page < 11; page++) {
    const d = await graph('me/adaccounts', token, { fields, limit: '200', ...(after ? { after } : {}) });
    out.push(...(d.data || []).map(toAccount));
    after = d.paging?.cursors?.after || '';
    if (!d.paging?.next || !after) break;
  }
  return out;
}

// The portfolio's name only comes if the person also granted business_management (the button asks just for
// ads_read): without it Meta refuses the whole request, so the list is read again without that field.
export async function listAdAccounts(token: string): Promise<AdAccount[]> {
  try {
    return await readAdAccounts(token, `${ACCOUNT_FIELDS},business{id,name}`);
  } catch (e: any) {
    if (!/business_management/i.test(String(e?.message))) throw e;
    return readAdAccounts(token, ACCOUNT_FIELDS);
  }
}

export const cleanAccountId = (v: unknown) => String(v ?? '').replace(/^act_/i, '').replace(/\D/g, '').slice(0, 25);

export async function adAccount(token: string, accountId: string): Promise<AdAccount> {
  return toAccount(await graph(`act_${accountId}`, token, { fields: ACCOUNT_FIELDS }));
}

// ---------- reading spend and creatives ----------

export interface AdInsight {
  adId: string;
  adName: string;
  campaignName: string;
  adsetName: string;
  spend: number;
  impressions: number;
  clicks: number; // link clicks
  metaChats: number; // messaging conversations started (Meta's count)
  results: number; // Meta's "Resultados": what the ad set optimizes for (conversations, purchases, leads…)
  resultLabel: string; // "Conversaciones", "Compras"…
}

const cache = new Map<string, { data: unknown; until: number }>();
async function cached<T>(key: string, ms: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.data as T;
  const data = await load();
  cache.set(key, { data, until: Date.now() + ms });
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return data;
}
export const forgetAdsCache = () => cache.clear();

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const action = (actions: any[] | undefined, ...types: string[]) => (actions || []).filter((a) => types.includes(a?.action_type)).reduce((n, a) => n + num(a.value), 0);

// "Resultados" as Meta's Ads Manager counts them: the action the ad set optimizes for. The first type found wins
// (Meta reports the same purchase under several names, so they are never added together).
const RESULT_TYPES: { goals: string[]; label: string; types: string[] }[] = [
  { goals: ['CONVERSATIONS', 'REPLIES'], label: 'Conversaciones', types: ['onsite_conversion.messaging_conversation_started_7d'] },
  { goals: ['OFFSITE_CONVERSIONS', 'VALUE', 'CONVERSIONS'], label: 'Compras', types: ['omni_purchase', 'offsite_conversion.fb_pixel_purchase', 'purchase', 'onsite_web_purchase'] },
  { goals: ['LEAD_GENERATION', 'QUALITY_LEAD'], label: 'Clientes potenciales', types: ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'] },
  { goals: ['LANDING_PAGE_VIEWS'], label: 'Visitas a la página', types: ['landing_page_view', 'omni_landing_page_view'] },
  { goals: ['LINK_CLICKS'], label: 'Clics en el enlace', types: ['link_click'] },
  { goals: ['THRUPLAY'], label: 'Reproducciones', types: ['video_view'] },
  { goals: ['POST_ENGAGEMENT'], label: 'Interacciones', types: ['post_engagement'] },
];
export function resultOf(goal: string | undefined, actions: any[] | undefined): { results: number; resultLabel: string } {
  const first = (types: string[]) => {
    for (const t of types) {
      const v = action(actions, t);
      if (v > 0) return v;
    }
    return 0;
  };
  const known = RESULT_TYPES.find((r) => r.goals.includes(String(goal || '').toUpperCase()));
  if (known) return { results: first(known.types), resultLabel: known.label };
  // Unknown goal: conversations for click-to-WhatsApp ads, else purchases, else link clicks.
  for (const r of [RESULT_TYPES[0], RESULT_TYPES[1], RESULT_TYPES[4]]) {
    const v = first(r.types);
    if (v > 0) return { results: v, resultLabel: r.label };
  }
  return { results: 0, resultLabel: 'Resultados' };
}

export async function adInsights(cfg: AdsConfig, since: string, until: string): Promise<AdInsight[]> {
  if (!cfg.accountId) return [];
  return cached(`ins2:${cfg.accountId}:${cfg.token.slice(-12)}:${since}:${until}`, 10 * 60000, async () => {
    const out: AdInsight[] = [];
    let d = await graph(`act_${cfg.accountId}/insights`, cfg.token, {
      level: 'ad',
      fields: 'ad_id,ad_name,campaign_name,adset_name,optimization_goal,spend,impressions,inline_link_clicks,actions',
      time_range: JSON.stringify({ since, until }),
      limit: '500',
    });
    for (let page = 0; page < 10; page++) {
      for (const r of d.data || []) {
        out.push({
          adId: String(r.ad_id),
          adName: String(r.ad_name || ''),
          campaignName: String(r.campaign_name || ''),
          adsetName: String(r.adset_name || ''),
          spend: num(r.spend),
          impressions: num(r.impressions),
          clicks: num(r.inline_link_clicks),
          metaChats: action(r.actions, 'onsite_conversion.messaging_conversation_started_7d'),
          ...resultOf(r.optimization_goal, r.actions),
        });
      }
      const after = d.paging?.cursors?.after;
      if (!d.paging?.next || !after) break;
      d = await graph(`act_${cfg.accountId}/insights`, cfg.token, {
        level: 'ad',
        fields: 'ad_id,ad_name,campaign_name,adset_name,optimization_goal,spend,impressions,inline_link_clicks,actions',
        time_range: JSON.stringify({ since, until }),
        limit: '500',
        after,
      });
    }
    return out;
  });
}

// Spend per ad and day (Rentabilidad): one row per ad with spend on each day of the range.
export interface AdDaySpend {
  date: string; // YYYY-MM-DD (account time zone)
  adId: string;
  campaign: string;
  spend: number;
}
export async function adDailySpend(cfg: AdsConfig, since: string, until: string): Promise<AdDaySpend[]> {
  if (!cfg.accountId) return [];
  return cached(`day:${cfg.accountId}:${cfg.token.slice(-12)}:${since}:${until}`, 10 * 60000, async () => {
    const out: AdDaySpend[] = [];
    const params = { level: 'ad', fields: 'ad_id,campaign_name,spend', time_range: JSON.stringify({ since, until }), time_increment: '1', limit: '500' };
    let d = await graph(`act_${cfg.accountId}/insights`, cfg.token, params);
    for (let page = 0; page < 40; page++) {
      for (const r of d.data || []) {
        const spend = num(r.spend);
        if (spend > 0) out.push({ date: String(r.date_start || since), adId: String(r.ad_id), campaign: String(r.campaign_name || ''), spend });
      }
      const after = d.paging?.cursors?.after;
      if (!d.paging?.next || !after) break;
      d = await graph(`act_${cfg.accountId}/insights`, cfg.token, { ...params, after });
    }
    return out;
  });
}

export interface AdCreative {
  name: string;
  status: string; // ACTIVE, PAUSED, ...
  thumb: string | null; // best image (video cover for videos)
  thumbs: string[]; // every image we know, best first: the page falls back to the next one if one does not load
  kind: 'video' | 'image' | 'other';
  previewLink: string | null; // Meta's shareable preview (opens the real ad on Facebook)
  campaign?: string;
  adset?: string;
}

// Images and status for a list of ads, in good resolution: the creative's own image (or the image behind its
// hash), the video's best thumbnail, and only as a last resort Meta's small "thumbnail_url". Tries the account's
// /ads edge, then a plain multi-id read. Failures are not cached and are reported so the page can say why.
const CREATIVE_FIELDS =
  'id,name,effective_status,preview_shareable_link,campaign{name},adset{name},creative{thumbnail_url,image_url,image_hash,object_type,video_id,object_story_spec{video_data{image_url,video_id},link_data{picture,image_hash}},asset_feed_spec{images{hash,url},videos{video_id,thumbnail_url}}}';
const CREATIVE_FIELDS_PLAIN = 'id,name,effective_status,preview_shareable_link,campaign{name},adset{name},creative{thumbnail_url,image_url,image_hash,object_type,video_id}';

interface RawCreative {
  name: string;
  campaign: string;
  adset: string;
  status: string;
  previewLink: string | null;
  videoId: string | null;
  hash: string | null;
  direct: string | null; // a full-size image URL Meta already gave
  small: string | null; // thumbnail_url (64px)
  kind: 'video' | 'image' | 'other';
}

function toRaw(a: any): RawCreative {
  const c = a?.creative || {};
  const story = c.object_story_spec || {};
  const feed = c.asset_feed_spec || {};
  const videoId = c.video_id || story.video_data?.video_id || feed.videos?.[0]?.video_id || null;
  const direct = c.image_url || story.link_data?.picture || feed.images?.find((i: any) => i?.url)?.url || story.video_data?.image_url || null;
  const hash = c.image_hash || story.link_data?.image_hash || feed.images?.find((i: any) => i?.hash)?.hash || null;
  return {
    name: String(a?.name || ''),
    campaign: String(a?.campaign?.name || ''),
    adset: String(a?.adset?.name || ''),
    status: String(a?.effective_status || ''),
    previewLink: typeof a?.preview_shareable_link === 'string' ? a.preview_shareable_link : null,
    videoId: videoId ? String(videoId) : null,
    hash: hash ? String(hash) : null,
    direct,
    small: c.thumbnail_url || feed.videos?.[0]?.thumbnail_url || null,
    kind: videoId || c.object_type === 'VIDEO' ? 'video' : direct || hash || c.object_type === 'PHOTO' ? 'image' : 'other',
  };
}

// Full-size URLs for image hashes of one ad account.
async function imagesByHash(cfg: AdsConfig, accountId: string, hashes: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < hashes.length; i += 50) {
    const d = await graph(`act_${accountId}/adimages`, cfg.token, { hashes: JSON.stringify(hashes.slice(i, i + 50)), fields: 'hash,url,permalink_url' }).catch(() => null);
    for (const im of d?.data || []) if (im?.hash && (im.url || im.permalink_url)) out[String(im.hash)] = String(im.url || im.permalink_url);
  }
  return out;
}

// Thumbnails of each video, biggest first.
async function videoPictures(cfg: AdsConfig, ids: string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (let i = 0; i < ids.length; i += 50) {
    const d = await graph('', cfg.token, { ids: ids.slice(i, i + 50).join(','), fields: 'picture,thumbnails{uri,width,height,is_preferred}' }).catch(() => null);
    for (const [id, v] of Object.entries((d || {}) as Record<string, any>)) {
      const thumbs: any[] = v?.thumbnails?.data || [];
      const sorted = thumbs.filter((t) => t?.uri).sort((a, b) => Number(Boolean(b.is_preferred)) - Number(Boolean(a.is_preferred)) || (b.width || 0) - (a.width || 0));
      const list = [...sorted.map((t) => String(t.uri)), ...(v?.picture ? [String(v.picture)] : [])];
      if (list.length) out[id] = list;
    }
  }
  return out;
}

export async function adCreatives(cfg: AdsConfig, ids: string[]): Promise<{ creatives: Record<string, AdCreative>; error: string | null }> {
  const out: Record<string, AdCreative> = {};
  const todo = Array.from(new Set(ids.filter((id) => /^\d{6,25}$/.test(id))));
  let error: string | null = null;
  for (let i = 0; i < todo.length; i += 50) {
    const chunk = todo.slice(i, i + 50);
    const key = `cr4:${cfg.accountId}:${chunk.join(',')}`;
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) {
      Object.assign(out, hit.data as Record<string, AdCreative>);
      continue;
    }
    const raw: Record<string, RawCreative> = {};
    const attempts: (() => Promise<void>)[] = [
      async () => {
        const d = await graph(`act_${cfg.accountId}/ads`, cfg.token, {
          fields: CREATIVE_FIELDS,
          filtering: JSON.stringify([{ field: 'ad.id', operator: 'IN', value: chunk }]),
          limit: '100',
        });
        for (const a of d.data || []) raw[String(a.id)] = toRaw(a);
      },
      async () => {
        const missing = chunk.filter((id) => !raw[id]);
        if (!missing.length) return;
        const d = await graph('', cfg.token, { ids: missing.join(','), fields: CREATIVE_FIELDS_PLAIN });
        for (const [id, a] of Object.entries(d as Record<string, any>)) raw[id] = toRaw(a);
      },
    ];
    for (const run of attempts) {
      try {
        await run();
        if (chunk.every((id) => raw[id])) break; // ads of other accounts are filled by the next attempt
      } catch (e: any) {
        error = e?.message || String(e);
        console.error('Meta Ads creatives', cfg.accountId, error);
      }
    }
    const list = Object.values(raw);
    const [byHash, byVideo] = await Promise.all([
      cfg.accountId ? imagesByHash(cfg, cfg.accountId, Array.from(new Set(list.filter((r) => r.hash).map((r) => r.hash!)))) : Promise.resolve({} as Record<string, string>),
      videoPictures(cfg, Array.from(new Set(list.filter((r) => r.videoId).map((r) => r.videoId!)))).catch(() => ({}) as Record<string, string[]>),
    ]);
    const got: Record<string, AdCreative> = {};
    for (const [id, r] of Object.entries(raw)) {
      const thumbs = Array.from(
        new Set([...((r.videoId && byVideo[r.videoId]) || []), r.direct, r.hash ? byHash[r.hash] : null, r.small].filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u))),
      );
      got[id] = {
        name: r.name,
        status: r.status,
        thumb: thumbs[0] || null,
        thumbs,
        kind: r.kind,
        previewLink: r.previewLink,
        campaign: r.campaign || undefined,
        adset: r.adset || undefined,
      };
    }
    if (Object.keys(got).length) {
      error = null;
      cache.set(key, { data: got, until: Date.now() + 60 * 60000 });
    }
    Object.assign(out, got);
  }
  return { creatives: out, error };
}

// ---------- ad preview (how the ad looks, video playable) ----------

export const PREVIEW_FORMATS = ['MOBILE_FEED_STANDARD', 'INSTAGRAM_STANDARD', 'INSTAGRAM_STORY'] as const;
export type PreviewFormat = (typeof PREVIEW_FORMATS)[number];

// Meta returns an <iframe> snippet; only its src (a facebook.com preview page) is passed to the browser.
export interface AdPreviewData {
  src: string | null; // Meta's preview iframe (facebook.com)
  video: string | null; // playable MP4, when Meta allows it
  poster: string | null;
  previewLink: string | null; // opens the ad on Facebook (needs a Facebook session)
  videoLink: string | null; // the video on Facebook
  notes: string[]; // what could not be loaded and why
}

// Meta answers with an <iframe> snippet. Take its src, whatever the quoting/escaping, if it is a Meta host.
export function iframeSrc(body: string): { src: string | null; why: string } {
  if (!body.trim()) return { src: null, why: 'respuesta vacía' };
  const html = body.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\\\//g, '/');
  const m = /<iframe[^>]*\ssrc\s*=\s*["']([^"']+)["']/i.exec(html);
  if (!m) return { src: null, why: 'sin iframe' };
  const url = m[1].replace(/&amp;/g, '&');
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {}
  if (url.startsWith('https://') && /(^|\.)(facebook\.com|fbsbx\.com|instagram\.com)$/.test(host)) return { src: url, why: '' };
  return { src: null, why: `dominio ${host || 'desconocido'}` };
}

const FALLBACK_FORMAT: Partial<Record<PreviewFormat, string>> = { MOBILE_FEED_STANDARD: 'DESKTOP_FEED_STANDARD', INSTAGRAM_STANDARD: 'INSTAGRAM_EXPLORE_GRID_HOME' };

export async function adPreview(cfg: AdsConfig, adId: string, format: PreviewFormat): Promise<AdPreviewData> {
  if (!cfg.accountId || !/^\d{6,25}$/.test(adId)) throw new AdsError('Anuncio no válido.');
  const key = `pv3:${cfg.accounts.map((a) => a.id).join(',')}:${adId}:${format}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.data as AdPreviewData;

  // The ad must belong to one of the store's connected accounts.
  const ad = await graph(adId, cfg.token, {
    fields: 'account_id,preview_shareable_link,creative{video_id,object_story_spec{video_data{video_id}},asset_feed_spec{videos{video_id}}}',
  }).catch(() => graph(adId, cfg.token, { fields: 'account_id,creative{video_id}' }));
  const accountId = String(ad.account_id || '');
  if (!cfg.accounts.some((a) => a.id === accountId)) throw new AdsError('Este anuncio no es de tus cuentas publicitarias.');
  const notes: string[] = [];

  // Preview iframe (plays videos). If this format gives nothing, try a close one.
  let src: string | null = null;
  const tried: string[] = [];
  for (const f of [format, FALLBACK_FORMAT[format]].filter(Boolean) as string[]) {
    try {
      const d = await graph(`${adId}/previews`, cfg.token, { ad_format: f });
      const r = iframeSrc(String(d?.data?.[0]?.body || ''));
      if (r.src) {
        src = r.src;
        break;
      }
      tried.push(`${f}: ${r.why}`);
      if (r.why !== 'respuesta vacía') console.error('Meta Ads preview body', adId, f, String(d?.data?.[0]?.body || '').slice(0, 300));
    } catch (e: any) {
      tried.push(`${f}: ${e?.message || e}`);
    }
  }
  if (!src) notes.push(`Meta no entregó la vista previa (${tried.join(' · ')}).`);

  // The video file: from the video itself, else from the ad account's video library.
  const c = ad?.creative || {};
  const vid = c.video_id || c.object_story_spec?.video_data?.video_id || c.asset_feed_spec?.videos?.[0]?.video_id || null;
  let video: string | null = null;
  let poster: string | null = null;
  let videoLink: string | null = null;
  if (vid) {
    const why: string[] = [];
    const take = (v: any) => {
      if (!video && v?.source && /^https:\/\//.test(v.source)) video = String(v.source);
      if (!poster && v?.picture) poster = String(v.picture);
      if (!videoLink && v?.permalink_url) videoLink = String(v.permalink_url).startsWith('http') ? String(v.permalink_url) : `https://www.facebook.com${v.permalink_url}`;
    };
    try {
      take(await graph(String(vid), cfg.token, { fields: 'source,picture,permalink_url' }));
      if (!video) why.push('el video no trae archivo');
    } catch (e: any) {
      why.push(String(e?.message || e));
    }
    if (!video) {
      try {
        const d = await graph(`act_${accountId}/advideos`, cfg.token, {
          fields: 'id,source,picture,permalink_url',
          filtering: JSON.stringify([{ field: 'id', operator: 'IN', value: [String(vid)] }]),
          limit: '5',
        });
        take((d?.data || []).find((x: any) => String(x?.id) === String(vid)));
        if (!video) why.push('la biblioteca de videos de la cuenta no lo trae');
      } catch (e: any) {
        why.push(`biblioteca de videos: ${e?.message || e}`);
      }
    }
    if (!video) notes.push(`No se pudo traer el archivo del video (${why.join(' · ')}). Usa “Ver anuncio en Facebook”.`);
  }
  const out: AdPreviewData = { src, video, poster, previewLink: typeof ad?.preview_shareable_link === 'string' ? ad.preview_shareable_link : null, videoLink, notes };
  // Only keep good answers: a failure is retried next time.
  if (src || video) cache.set(key, { data: out, until: Date.now() + 30 * 60000 });
  return out;
}

// Total spend of one ad account in a date range (for the "Mis tiendas" overview).
export async function accountSpend(cfg: AdsConfig, accountId: string, since: string, until: string): Promise<number> {
  return cached(`sp:${accountId}:${cfg.token.slice(-12)}:${since}:${until}`, 10 * 60000, async () => {
    const d = await graph(`act_${accountId}/insights`, cfg.token, { fields: 'spend', time_range: JSON.stringify({ since, until }) });
    return num(d?.data?.[0]?.spend);
  });
}
