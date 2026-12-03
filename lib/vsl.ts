// VSL (video sales letter) from vturb at the top of a landing. The seller pastes vturb's embed code; we never
// put that HTML on the page as is (it would run any script on konnexa.lat): we only read the player id and the
// player.js address, and load it only from vturb's own hosts.

export interface VslConfig {
  enabled?: boolean;
  embed: string; // vturb's code, as pasted
  title?: string; // short line above the video
  revealSeconds?: number; // 0 = right away; else Konnexa's buy button and the rest of the page appear at this second of the video
  buttonText?: string; // Konnexa's buy button on the video
  buttonPosition?: 'center' | 'top' | 'bottom'; // where on the video (default center)
}

// Counted on the server (once per browser session each): page opened with the video, buy button shown, button clicked.
export interface VslStats {
  views?: number;
  shown?: number;
  clicks?: number;
}
export type VslEvent = 'view' | 'shown' | 'click';
export const VSL_EVENTS: Record<VslEvent, keyof VslStats> = { view: 'views', shown: 'shown', click: 'clicks' };

export interface VturbPlayer {
  id: string; // "vid-…" (new player, <vturb-smartplayer>) or "vid_…" (old player, <div>)
  src: string; // player.js
  modern: boolean;
}

const HOSTS = /^(scripts\.converteai\.net|[a-z0-9-]+\.converteai\.net|[a-z0-9-]+\.vturb\.com(\.br)?|vturb\.com(\.br)?)$/i;

export function parseVturb(embed?: string): VturbPlayer | null {
  const code = String(embed || '');
  const id = /id\s*=\s*["'](vid[-_][A-Za-z0-9_-]{4,80})["']/.exec(code)?.[1];
  const src = /(?:\.src\s*=|src\s*=)\s*["'](https:\/\/[^"'\s]+?player\.js[^"'\s]*)["']/i.exec(code)?.[1];
  if (!id || !src) return null;
  try {
    const u = new URL(src);
    if (u.protocol !== 'https:' || !HOSTS.test(u.hostname)) return null;
    return { id, src: u.toString(), modern: /<vturb-smartplayer/i.test(code) || id.startsWith('vid-') };
  } catch {
    return null;
  }
}

// "2:30" → 150, "45" → 45.
export function parseSeconds(v: string): number {
  const parts = v.trim().split(':').map((x) => Number(x.replace(/\D/g, '')) || 0);
  return parts.length >= 2 ? parts[parts.length - 2] * 60 + parts[parts.length - 1] : parts[0] || 0;
}
export const fmtSeconds = (s?: number) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');
