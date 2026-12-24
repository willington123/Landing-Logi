// "Novedades": orders the carrier couldn't deliver and nobody has solved yet. One rule for the screen, Pedidos,
// the daily summary and the MCP connector.
import type { OrderItem, OrderStatus } from '@/lib/types';

type NoveltyOrder = Pick<OrderItem, 'status' | 'novelty' | 'noveltyResolved' | 'shipStatus' | 'hoko'>;
export interface OpenNovelty {
  text: string;
  at: string; // last news
  since: string; // when it started
}

const ON_THE_WAY: OrderStatus[] = ['confirmed_by_voice', 'shipped', 'admitted'];
// Hoko guide states that mean the package moves again ("En bodega" doesn't: it's still stuck).
const HOKO_MOVES = [2, 5, 7, 9, 10, 13, 14, 15];
const time = (iso?: string | null) => (iso ? new Date(iso).getTime() || 0 : 0);

export function openNovelty(o: NoveltyOrder): OpenNovelty | null {
  if (!ON_THE_WAY.includes(o.status)) return null;
  const ship = o.shipStatus;
  const carrier = ship?.stage === 'novelty' ? ship : null;
  const at = Math.max(time(carrier?.at), time(o.novelty?.at));
  if (!at || time(o.noveltyResolved?.at) >= at) return null;
  // The carrier moved it afterwards: it isn't stuck anymore.
  if (ship?.stage && !carrier && time(ship.at) > at && !/bodega|acopio/i.test(ship.text || '')) return null;
  if (HOKO_MOVES.includes(Number(o.hoko?.guideState ?? -1)) && time(o.hoko?.updatedAt) > at) return null;
  return {
    text: carrier?.novelty || o.novelty?.fields?.novelty || o.novelty?.text || carrier?.text || 'Novedad de entrega',
    at: new Date(at).toISOString(),
    since: o.novelty?.since || new Date(Math.min(...[time(carrier?.at), time(o.novelty?.at)].filter(Boolean))).toISOString(),
  };
}

// A new piece of news about a novelty that was already open keeps its first day.
export const noveltySince = (o: NoveltyOrder, now: string) => openNovelty(o)?.since || now;

export const daysOpen = (since: string, now = Date.now()) => Math.max(0, Math.floor((now - time(since)) / 86400000));
export const LATE_DAYS = 3;

// The columns of an order the rule reads, and the row they come back as.
export const NOVELTY_COLUMNS =
  'status, novelty:data->novelty, resolved:data->noveltyResolved, hoko_state:data->hoko->guideState, hoko_at:data->hoko->>updatedAt, stage:data->shipStatus->>stage, ship_text:data->shipStatus->>text, ship_novelty:data->shipStatus->>novelty, ship_at:data->shipStatus->>at';
export const noveltyFromRow = (r: any): NoveltyOrder => ({
  status: r.status,
  novelty: r.novelty || null,
  noveltyResolved: r.resolved || null,
  shipStatus: r.ship_at ? { stage: r.stage || null, text: r.ship_text || '', novelty: r.ship_novelty || null, at: r.ship_at, source: '' } : undefined,
  hoko: r.hoko_at ? { guideState: r.hoko_state ?? null, updatedAt: r.hoko_at } : undefined,
});

// One row of the Novedades screen.
export interface NoveltyItem {
  order: OrderItem; // only the fields the screen uses
  open: OpenNovelty | null; // null = solved
}
export const RESOLVED_DAYS = 15;
