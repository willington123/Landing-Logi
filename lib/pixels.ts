// Advertising pixels of a store (page /pixeles). Shared by the panel, the public landings and the server.
// A pixel is added once and applies to every landing or only to the chosen ones; the access token never leaves the server.

export type PixelPlatform = 'meta' | 'tiktok';
// "Lead" (Meta) and "SubmitForm" (TikTok) are each platform's own name for "sent the order form".
export type PixelEventName = 'Purchase' | 'Lead' | 'SubmitForm';

// What the public landing needs.
export interface PublicPixel {
  platform: PixelPlatform;
  pixelId: string;
}
export interface PixelEvent extends PublicPixel {
  event: PixelEventName;
}

// A row of the panel (the token only as a hint).
export interface PixelRow extends PublicPixel {
  id: string;
  name: string;
  active: boolean;
  landings: 'all' | string[];
  token: string | null; // masked
  shared: boolean; // without its own token: uses the store-wide connection from before
}

export const PLATFORM_NAME: Record<PixelPlatform, string> = { meta: 'Facebook e Instagram', tiktok: 'TikTok' };
export const FORM_EVENT: Record<PixelPlatform, PixelEventName> = { meta: 'Lead', tiktok: 'SubmitForm' };
export const pixelKey = (p: PublicPixel) => `${p.platform}:${p.pixelId}`;

export const cleanPixelId = (platform: PixelPlatform, v: string) => (platform === 'meta' ? v.replace(/\D/g, '') : v.toUpperCase().replace(/[^A-Z0-9]/g, ''));
export const validPixelId = (platform: PixelPlatform, id?: string | null) => (platform === 'meta' ? /^\d{10,20}$/ : /^[A-Z0-9]{15,30}$/).test(id || '');
export const PIXEL_ID_HELP: Record<PixelPlatform, string> = {
  meta: 'El ID del píxel de Facebook tiene unos 15 o 16 números.',
  tiktok: 'El ID del píxel de TikTok tiene unas 20 letras y números, sin espacios.',
};

// Added to the landing's link in the ad, so each order says which campaign and ad brought it.
export const AD_PARAMS: Record<PixelPlatform, string> = {
  meta: 'utm_source=facebook&utm_campaign={{campaign.name}}&utm_content={{ad.id}}',
  tiktok: 'utm_source=tiktok&utm_campaign=__CAMPAIGN_NAME__&utm_content=__CID__',
};
export const adLink = (url: string, platform: PixelPlatform) => `${url}${url.includes('?') ? '&' : '?'}${AD_PARAMS[platform]}`;

type LegacyIds = { id: string; metaPixelId?: string; tiktokPixelId?: string };
const legacyOf = (l: LegacyIds): PublicPixel[] =>
  ([['meta', l.metaPixelId], ['tiktok', l.tiktokPixelId]] as [PixelPlatform, string | undefined][])
    .filter(([platform, id]) => validPixelId(platform, id))
    .map(([platform, id]) => ({ platform, pixelId: id! }));

// The pixels of a landing: the ones on the list that apply to it, plus the one written in the landing itself.
// Once a pixel is on the list, the list decides (turning it off there turns it off everywhere).
export function pixelsFor<T extends PublicPixel & { active: boolean; landings: 'all' | string[] }>(list: T[], landing: LegacyIds): (T | PublicPixel)[] {
  const listed = new Set(list.map(pixelKey));
  return [
    ...list.filter((p) => p.active && (p.landings === 'all' || p.landings.includes(landing.id))),
    ...legacyOf(landing).filter((p) => !listed.has(pixelKey(p))),
  ];
}

// Pixels written in landings that aren't on the list yet.
export function unlistedPixels(list: PublicPixel[], landings: LegacyIds[]): (PublicPixel & { landings: string[] })[] {
  const listed = new Set(list.map(pixelKey));
  const out = new Map<string, PublicPixel & { landings: string[] }>();
  for (const l of landings)
    for (const p of legacyOf(l)) {
      const k = pixelKey(p);
      if (listed.has(k)) continue;
      const row = out.get(k) || { ...p, landings: [] };
      row.landings.push(l.id);
      out.set(k, row);
    }
  return Array.from(out.values());
}
