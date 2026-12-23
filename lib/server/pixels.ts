// The store's advertising pixels (page /pixeles), saved with its connections: tokens are encrypted and only used here.
import { forgetLanding } from '@/lib/server/landing-public';
import { randomBytes } from 'crypto';
import { db, listLandingRefs } from '@/lib/server/db';
import { capiConfig, seal, storedIntegrations, tiktokConfig, updateIntegrations } from '@/lib/server/integrations';
import { decrypt, mask } from '@/lib/server/secrets';
import { currentOrgId } from '@/lib/server/tenant';
import { cleanPixelId, pixelKey, pixelsFor, unlistedPixels, validPixelId, PIXEL_ID_HELP, type PixelPlatform, type PixelRow, type PublicPixel } from '@/lib/pixels';
import type { LandingPageConfig } from '@/lib/types';

export interface StoredPixel extends PublicPixel {
  id: string;
  name: string;
  active: boolean;
  landings: 'all' | string[];
  token?: string | null; // encrypted
  shared?: boolean; // brought from a landing: keeps using the store-wide token of before
  createdAt: string;
}

const MAX_PIXELS = 30;
const userError = (msg: string) => Object.assign(new Error(msg), { userFacing: true });
const list = async (orgId: string) => (await storedIntegrations(orgId)).pixels || [];

// For the public page: ids only.
export async function publicPixels(landing: LandingPageConfig, orgId: string): Promise<PublicPixel[]> {
  return pixelsFor(await list(orgId), landing).map(({ platform, pixelId }) => ({ platform, pixelId }));
}

export interface ServerPixel extends PublicPixel {
  token: string | null; // null = only the browser pixel
  testCode: string | null;
}

// The landing's pixels with the token each one uses to report from the server.
export async function serverPixels(landing: LandingPageConfig): Promise<ServerPixel[]> {
  const orgId = await currentOrgId();
  const pixels = pixelsFor(await list(orgId), landing);
  const common = { meta: null, tiktok: null } as Record<PixelPlatform, { token: string; testCode: string | null } | null>;
  if (pixels.some((p) => p.platform === 'meta')) common.meta = await capiConfig(orgId);
  if (pixels.some((p) => p.platform === 'tiktok')) common.tiktok = await tiktokConfig(orgId);
  return pixels.map((p) => {
    const own = 'id' in p ? decrypt(p.token) : null;
    const shared = !own && (!('id' in p) || p.shared) ? common[p.platform] : null;
    return { platform: p.platform, pixelId: p.pixelId, token: own || shared?.token || null, testCode: shared?.testCode || null };
  });
}

const toRow = (p: StoredPixel, common: Record<PixelPlatform, boolean>): PixelRow => ({
  id: p.id,
  platform: p.platform,
  pixelId: p.pixelId,
  name: p.name,
  active: p.active,
  landings: p.landings,
  token: p.token ? mask(decrypt(p.token)) : null,
  shared: !p.token && Boolean(p.shared && common[p.platform]),
});

export async function pixelsOverview() {
  const orgId = await currentOrgId();
  const [pixels, landings, meta, tiktok] = await Promise.all([list(orgId), listLandingRefs(), capiConfig(orgId), tiktokConfig(orgId)]);
  const common = { meta: Boolean(meta), tiktok: Boolean(tiktok) };
  return {
    pixels: pixels.map((p) => toRow(p, common)),
    found: unlistedPixels(pixels, landings),
    landings: landings.map(({ id, name, slug, published }) => ({ id, name, slug, published })),
  };
}

export interface PixelInput {
  id?: string;
  platform?: string;
  pixelId?: string;
  name?: string;
  active?: boolean;
  landings?: unknown;
  token?: string;
  shared?: boolean;
}

export async function savePixel(b: PixelInput): Promise<void> {
  const current = await list(await currentOrgId());
  const old = b.id ? current.find((p) => p.id === b.id) : null;
  if (b.id && !old) throw userError('Ese píxel ya no está en la lista. Recarga la página.');
  const platform = old?.platform || (b.platform as PixelPlatform);
  if (platform !== 'meta' && platform !== 'tiktok') throw userError('Elige la plataforma del píxel.');
  const pixelId = b.pixelId === undefined && old ? old.pixelId : cleanPixelId(platform, String(b.pixelId || ''));
  if (!validPixelId(platform, pixelId)) throw userError(PIXEL_ID_HELP[platform]);
  if (current.some((p) => p.id !== old?.id && pixelKey(p) === pixelKey({ platform, pixelId }))) throw userError('Ese píxel ya está en la lista. Edítalo en vez de agregarlo otra vez.');
  if (!old && current.length >= MAX_PIXELS) throw userError(`Puedes tener hasta ${MAX_PIXELS} píxeles.`);

  let landings: StoredPixel['landings'] = old?.landings || 'all';
  if (b.landings !== undefined) {
    landings = Array.isArray(b.landings) ? Array.from(new Set(b.landings.map(String))).slice(0, 500) : 'all';
    if (Array.isArray(landings) && !landings.length) throw userError('Elige al menos una landing, o marca «Todas».');
  }
  const token = String(b.token || '').trim();
  if (token && (token.length < 20 || token.length > 1000 || /\s/.test(token))) throw userError('Ese token no parece completo. Cópialo de nuevo y pégalo entero.');

  // A token belongs to its pixel: with another id, the saved one no longer applies.
  const moved = Boolean(old && old.pixelId !== pixelId);
  const next: StoredPixel = {
    id: old?.id || `px-${randomBytes(6).toString('hex')}`,
    platform,
    pixelId,
    name: b.name === undefined && old ? old.name : String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    active: typeof b.active === 'boolean' ? b.active : old?.active ?? true,
    landings,
    token: token ? seal(token) : moved ? null : old?.token || null,
    shared: token || moved ? false : old ? Boolean(old.shared) : Boolean(b.shared),
    createdAt: old?.createdAt || new Date().toISOString(),
  };
  await updateIntegrations((s) => {
    const all = s.pixels || [];
    return { ...s, pixels: all.some((p) => p.id === next.id) ? all.map((p) => (p.id === next.id ? next : p)) : [...all, next] };
  });
}

// Also clears it from the landings that had it written inside; otherwise it would keep working there.
export async function removePixel(id: string): Promise<PublicPixel | null> {
  const gone = (await list(await currentOrgId())).find((p) => p.id === id);
  if (!gone) return null;
  const field = gone.platform === 'meta' ? 'metaPixelId' : 'tiktokPixelId';
  const d = await db();
  const { data, error } = await d.from('landings').select('id, data').eq(`data->>${field}`, gone.pixelId);
  if (error) throw new Error(error.message);
  for (const row of data || []) {
    const { [field]: _old, ...rest } = row.data as Record<string, unknown>;
    const { error: e } = await d.from('landings').update({ data: rest }).eq('id', row.id);
    if (e) throw new Error(e.message);
    forgetLanding(row.id as string, (rest as { slug?: string }).slug);
  }
  await updateIntegrations((s) => ({ ...s, pixels: (s.pixels || []).filter((p) => p.id !== id) }));
  return { platform: gone.platform, pixelId: gone.pixelId };
}

export async function pixelToken(id: string): Promise<(PublicPixel & { token: string }) | null> {
  const orgId = await currentOrgId();
  const p = (await list(orgId)).find((x) => x.id === id);
  if (!p) return null;
  const token = decrypt(p.token) || (p.shared ? (p.platform === 'meta' ? await capiConfig(orgId) : await tiktokConfig(orgId))?.token : null);
  return token ? { platform: p.platform, pixelId: p.pixelId, token } : null;
}
