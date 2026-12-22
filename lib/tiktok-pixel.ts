'use client';

// TikTok Pixel for public landing pages.
// Same loader as the official snippet TikTok gives you (ttq), loaded once per page.

declare global {
  interface Window {
    ttq?: any;
    TiktokAnalyticsObject?: string;
  }
}

const loaded = new Set<string>();

export function isValidTiktokPixel(id?: string): boolean {
  return Boolean(id && /^[A-Z0-9]{15,30}$/.test(id.trim()));
}

// Several pixels can share the page: all are loaded first and one page view goes to all of them.
export function initTiktokPixels(pixelIds: string[]) {
  if (typeof window === 'undefined') return;
  const ids = pixelIds.map((id) => id.trim()).filter((id) => isValidTiktokPixel(id) && !loaded.has(id));
  if (!ids.length) return;
  if (!window.ttq) {
    window.TiktokAnalyticsObject = 'ttq';
    const ttq: any = [];
    window.ttq = ttq;
    ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent'];
    ttq.setAndDefer = (t: any, e: string) => {
      t[e] = (...args: unknown[]) => t.push([e, ...args]);
    };
    for (const m of ttq.methods) ttq.setAndDefer(ttq, m);
    ttq.instance = (t: string) => {
      const e = ttq._i[t] || [];
      for (const m of ttq.methods) ttq.setAndDefer(e, m);
      return e;
    };
    ttq.load = (e: string, n?: Record<string, unknown>) => {
      const r = 'https://analytics.tiktok.com/i18n/pixel/events.js';
      ttq._i = ttq._i || {};
      ttq._i[e] = [];
      ttq._i[e]._u = r;
      ttq._t = ttq._t || {};
      ttq._t[e] = +new Date();
      ttq._o = ttq._o || {};
      ttq._o[e] = n || {};
      const s = document.createElement('script');
      s.type = 'text/javascript';
      s.async = true;
      s.src = `${r}?sdkid=${e}&lib=ttq`;
      document.head.appendChild(s);
    };
  }
  for (const id of ids) {
    loaded.add(id);
    window.ttq.load(id);
  }
  window.ttq.page();
}

type TiktokEventName = 'ViewContent' | 'InitiateCheckout' | 'SubmitForm' | 'Purchase';

export interface TiktokProduct {
  id: string;
  name: string;
  quantity: number;
  value: number;
  currency: string;
}

// eventId lets TikTok deduplicate against the server event (Events API) with the same id.
// With pixelId only that pixel gets it (each can count the order form differently).
export function trackTiktok(event: TiktokEventName, p: TiktokProduct, eventId?: string, pixelId?: string) {
  if (typeof window === 'undefined' || !window.ttq) return;
  const ttq = pixelId ? window.ttq.instance(pixelId) : window.ttq;
  const props = {
    contents: [{ content_id: p.id, content_type: 'product', content_name: p.name, quantity: p.quantity }],
    content_type: 'product',
    value: p.value,
    currency: p.currency,
  };
  if (eventId) ttq.track(event, props, { event_id: eventId });
  else ttq.track(event, props);
}

const sentOnce = new Set<string>();
export function trackTiktokOnce(key: string, event: TiktokEventName, p: TiktokProduct) {
  if (sentOnce.has(key)) return;
  sentOnce.add(key);
  trackTiktok(event, p);
}
