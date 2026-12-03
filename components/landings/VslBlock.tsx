'use client';

// Sales video (vturb) at the very top of a landing. While it plays, the rest of the page can stay hidden and appear
// at the second of the VIDEO the seller chose (when vturb shows its buy button): vturb's own "displayHiddenElements"
// shows everything with the VSL_HIDE class once the person has watched up to there. Only if the video can't play
// at all (script blocked or failed, old player that never reports ready) the page opens after 25 s.
// At that same second Konnexa shows its own buy button under the video, and counts (once per browser session):
// people who opened the page with the video, people who saw the button and people who clicked it.
import React, { useEffect, useState } from 'react';
import { PlayCircle, ShieldCheck, ShoppingCart, Truck, Wallet, type LucideIcon } from 'lucide-react';
import type { LandingPageConfig } from '@/lib/types';
import { fmtSeconds, parseVturb, type VslEvent, type VturbPlayer } from '@/lib/vsl';

export const VSL_HIDE = 'kx-vsl-hide';

function trackVsl(landingId: string, event: VslEvent) {
  const key = `kx-vsl-ev-${landingId}-${event}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {}
  fetch('/api/public/view', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ landingId, vsl: event }), keepalive: true }).catch(() => {});
}

export function useVsl(config: LandingPageConfig, previewMode: boolean) {
  const vsl = config.vsl;
  const player = vsl?.enabled ? parseVturb(vsl.embed) : null;
  const seconds = Math.max(0, Math.round(vsl?.revealSeconds || 0));
  const gated = Boolean(player) && !previewMode && seconds > 0;
  const key = player ? `kx-vsl-${player.id}` : '';
  const [revealed, setRevealed] = useState(false);

  // Load vturb's player once.
  useEffect(() => {
    if (!player || document.querySelector(`script[data-kx-vsl="${player.id}"]`)) return;
    const s = document.createElement('script');
    s.src = player.src;
    s.async = true;
    s.dataset.kxVsl = player.id;
    document.head.appendChild(s);
  }, [player?.id, player?.src]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!gated || !player) return;
    try {
      if (localStorage.getItem(key)) return setRevealed(true); // already saw it: don't make them wait again
    } catch {}
    const show = () => {
      setRevealed(true);
      try {
        localStorage.setItem(key, '1');
      } catch {}
    };
    // vturb counts the seconds of the VIDEO (not of the visit): the page opens only when the person has watched
    // up to that point, the same moment vturb shows its buy button.
    let handled = false;
    const take = (el: any) => {
      if (handled || !el || typeof el.displayHiddenElements !== 'function') return;
      handled = true;
      try {
        el.displayHiddenElements(seconds, [`.${VSL_HIDE}`], { persist: true });
      } catch {
        handled = false;
      }
    };
    const onReady = (e: Event) => take((e as CustomEvent).detail?.player || e.target || document.getElementById(player.id));
    document.addEventListener('player:ready', onReady);
    let el: HTMLElement | null = null;
    customElements.whenDefined('vturb-smartplayer').then(() => {
      el = document.getElementById(player.id);
      el?.addEventListener('player:ready', onReady);
    });
    // Only if the video can't play at all (script blocked or failed, old player): open the page so the sale isn't lost.
    const script = document.querySelector(`script[data-kx-vsl="${player.id}"]`);
    const giveUp = () => {
      if (!handled) show();
    };
    script?.addEventListener('error', giveUp);
    const fallback = window.setTimeout(giveUp, 25_000);
    // vturb shows the hidden elements by itself; notice it so the page stays open on the next visit.
    const watch = window.setInterval(() => {
      const el = document.querySelector(`.${VSL_HIDE}`) as HTMLElement | null;
      if (el && getComputedStyle(el).display !== 'none') {
        window.clearInterval(watch);
        show();
      }
    }, 1000);
    return () => {
      document.removeEventListener('player:ready', onReady);
      el?.removeEventListener('player:ready', onReady);
      script?.removeEventListener('error', giveUp);
      window.clearTimeout(fallback);
      window.clearInterval(watch);
    };
  }, [gated, key, seconds]); // eslint-disable-line react-hooks/exhaustive-deps

  return { player, gated, hidden: gated && !revealed, seconds, hideClass: gated ? VSL_HIDE : undefined };
}

export interface VslTheme {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  primary: string;
  onPrimary: string;
}

// Product pictures of the page, without repeats: main photo, packs, scene, gallery, ingredients.
function productPhotos(config: LandingPageConfig): string[] {
  const im = config.impact;
  const list = [
    config.mainImage,
    ...Object.values(im?.packImages || {}),
    im?.heroImage,
    config.sales?.heroImage,
    ...(config.galleryImages || []),
    ...(im?.ingredients || []).map((x) => x.image),
  ].filter((x): x is string => typeof x === 'string' && x.length > 0);
  return Array.from(new Set(list));
}

const Seal = ({ icon: I, title, text, t }: { icon: LucideIcon; title: string; text: string; t: VslTheme }) => (
  <div className="flex flex-col items-center text-center gap-1 px-1">
    <span className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: `${t.primary}22`, color: t.primary }}>
      <I className="w-5 h-5" />
    </span>
    <p className="text-[12px] sm:text-[13px] font-extrabold uppercase leading-tight" style={{ color: t.text }}>{title}</p>
    <p className="text-[11px] sm:text-[12px] leading-tight" style={{ color: t.muted }}>{text}</p>
  </div>
);

export default function VslBlock({ config, player, hidden, seconds, previewMode, theme: t, onBuy }: { config: LandingPageConfig; player: VturbPlayer | null; hidden: boolean; seconds: number; previewMode: boolean; theme: VslTheme; onBuy: () => void }) {
  const track = Boolean(player) && !previewMode;
  useEffect(() => {
    if (track) trackVsl(config.id, 'view');
  }, [track, config.id]);
  useEffect(() => {
    if (track && !hidden) trackVsl(config.id, 'shown');
  }, [track, hidden, config.id]);
  if (!player) {
    if (previewMode && config.vsl?.enabled && config.vsl.embed?.trim())
      return <div className="px-4 py-3 text-center text-[13px] bg-amber-50 text-amber-800 border-b border-amber-200">No reconocimos el código de vturb. Pega el código completo del player (el que tiene «vturb-smartplayer» y «player.js»).</div>;
    return null;
  }
  const title = config.vsl?.title?.trim();
  const pos = config.vsl?.buttonPosition || 'center';
  const photos = productPhotos(config);
  const top = photos.slice(0, 3);
  const bottom = photos.length > 3 ? photos.slice(3, 9) : photos;
  const bar = (config.impact?.topBar || config.urgencyText || '').replace(/\*\*/g, '').trim() || 'Oferta especial · Pago contra entrega';
  // While the page is closed (and always in the editor) the video gets the seals and more photos under it.
  const extras = hidden || previewMode;
  return (
    <section style={{ background: t.bg, color: t.text }}>
      {/* Hidden until the chosen second of the video (vturb removes it). */}
      {hidden && <style>{`.${VSL_HIDE}{display:none}`}</style>}
      <div className="px-3 py-2 text-center text-[12px] sm:text-[13px] font-extrabold uppercase tracking-wide" style={{ background: t.primary, color: t.onPrimary }}>
        {bar}
      </div>
      <div className="relative overflow-hidden">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full blur-3xl opacity-25 pointer-events-none" style={{ background: t.primary }} />
        <div className="relative max-w-[720px] mx-auto px-3 sm:px-4 pt-5 pb-7">
          {/* Product photos above */}
          {top.length > 0 && (
            <div className="flex justify-center gap-2 sm:gap-3 mb-4">
              {top.map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt={config.productName}
                  className={`object-cover rounded-2xl ${top.length === 1 ? 'w-40 h-40' : i === 1 ? 'w-[34%] aspect-square -translate-y-1 scale-105' : 'w-[30%] aspect-square opacity-95'}`}
                  style={{ boxShadow: `0 14px 30px -14px ${t.primary}`, border: `2px solid ${t.primary}55` }}
                  loading="eager"
                />
              ))}
            </div>
          )}
          {title && <h1 className="mb-4 text-center text-[24px] sm:text-[32px] font-black leading-tight tracking-tight">{title}</h1>}

          {/* The video, framed */}
          <div className="rounded-2xl p-[3px]" style={{ background: `linear-gradient(135deg, ${t.primary}, ${t.primary}55, ${t.primary})`, boxShadow: `0 24px 60px -24px ${t.primary}` }}>
            <div className="relative rounded-[14px] overflow-hidden" style={{ background: '#000' }}>
              {player.modern
                ? React.createElement('vturb-smartplayer', { id: player.id, style: { display: 'block', margin: '0 auto', width: '100%' } })
                : <div id={player.id} style={{ position: 'relative', width: '100%' }} />}
              {/* Konnexa's buy button, on top of the video (center by default; top or bottom keep vturb's controls free):
                  appears at the chosen second of the video, together with the rest of the page. Only the button takes clicks. */}
              {!hidden && (
                <div className={`absolute inset-x-0 flex justify-center px-3 pointer-events-none z-10 ${pos === 'top' ? 'top-3 sm:top-4' : pos === 'bottom' ? 'bottom-[52px] sm:bottom-[60px]' : 'top-1/2 -translate-y-1/2'}`}>
                  <style>{`@keyframes kxVslIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}@keyframes kxVslPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}`}</style>
                  <div style={{ animation: 'kxVslIn .45s ease-out both' }} className="w-full max-w-[420px]">
                    <button
                      type="button"
                      onClick={() => {
                        if (track) trackVsl(config.id, 'click');
                        onBuy();
                      }}
                      className="pointer-events-auto w-full min-h-[56px] px-4 py-2.5 rounded-2xl flex flex-col items-center justify-center leading-tight"
                      style={{ background: t.primary, color: t.onPrimary, boxShadow: `0 12px 30px -8px rgba(0,0,0,.7), 0 0 0 3px ${t.onPrimary}33`, animation: 'kxVslPulse 1.8s ease-in-out infinite' }}
                    >
                      <span className="flex items-center gap-2 text-[17px] sm:text-[19px] font-black uppercase tracking-wide">
                        <ShoppingCart className="w-5 h-5 shrink-0" />
                        {config.vsl?.buttonText?.trim() || '¡Quiero el mío!'}
                      </span>
                      <span className="text-[11px] sm:text-[12px] font-semibold opacity-85">Pagas al recibir · {config.shippingCostText || 'Envío a todo el país'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {extras && (
            <>
              {seconds > 0 && (
                <p className="mt-4 mx-auto w-fit flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold" style={{ background: t.surface, color: t.text, border: `1px solid ${t.primary}55` }}>
                  <PlayCircle className="w-4 h-4 shrink-0" style={{ color: t.primary }} /> Dale play: la oferta aparece en el video
                </p>
              )}
              <div className="mt-6 grid grid-cols-3 gap-2 rounded-2xl py-4 px-2" style={{ background: t.surface }}>
                <Seal icon={Wallet} title="Pagas al recibir" text="Contra entrega" t={t} />
                <Seal icon={Truck} title="Envío" text={config.shippingCostText || 'A todo el país'} t={t} />
                <Seal icon={ShieldCheck} title="Garantía" text={config.guaranteeDays > 0 ? `${config.guaranteeDays} días` : 'Compra segura'} t={t} />
              </div>
              {/* Product photos below */}
              {bottom.length > 0 && (
                <div className="mt-5 -mx-3 sm:mx-0 px-3 sm:px-0 flex gap-2.5 overflow-x-auto snap-x [scrollbar-width:none]">
                  {bottom.map((src, i) => (
                    <img key={i} src={src} alt={config.productName} className="snap-start shrink-0 w-[42%] sm:w-[30%] aspect-square object-cover rounded-2xl" style={{ border: `1px solid ${t.primary}33` }} loading="lazy" decoding="async" />
                  ))}
                </div>
              )}
              {previewMode && seconds > 0 && (
                <p className="mt-4 text-center text-[12px]" style={{ color: t.muted }}>
                  Vista previa: en la página publicada el botón y lo de abajo aparecen en el minuto {fmtSeconds(seconds)} del video. Los sellos y las fotos de debajo del video se ven solo mientras la landing está cerrada.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
