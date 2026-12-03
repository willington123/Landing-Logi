'use client';

// Sales video (vturb) at the very top of a landing. While it plays, the rest of the page can stay hidden and appear
// at the second of the VIDEO the seller chose (when vturb shows its buy button): vturb's own "displayHiddenElements"
// shows everything with the VSL_HIDE class once the person has watched up to there. Only if the video can't play
// at all (script blocked or failed, old player that never reports ready) the page opens after 25 s.
import React, { useEffect, useState } from 'react';
import type { LandingPageConfig } from '@/lib/types';
import { fmtSeconds, parseVturb, type VturbPlayer } from '@/lib/vsl';

export const VSL_HIDE = 'kx-vsl-hide';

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

export default function VslBlock({ config, player, hidden, seconds, previewMode, dark }: { config: LandingPageConfig; player: VturbPlayer | null; hidden: boolean; seconds: number; previewMode: boolean; dark: boolean }) {
  if (!player) {
    if (previewMode && config.vsl?.enabled && config.vsl.embed?.trim())
      return <div className="px-4 py-3 text-center text-[13px] bg-amber-50 text-amber-800 border-b border-amber-200">No reconocimos el código de vturb. Pega el código completo del player (el que tiene «vturb-smartplayer» y «player.js»).</div>;
    return null;
  }
  const title = config.vsl?.title?.trim();
  return (
    <section className="px-3 sm:px-4 pt-5 pb-6" style={{ background: dark ? '#000' : '#fff' }}>
      {/* Hidden until the chosen second of the video (vturb removes it). */}
      {hidden && <style>{`.${VSL_HIDE}{display:none}`}</style>}
      <div className="max-w-[720px] mx-auto">
        {title && <h1 className={`mb-4 text-center text-[22px] sm:text-[30px] font-extrabold leading-tight ${dark ? 'text-white' : 'text-slate-900'}`}>{title}</h1>}
        {player.modern
          ? React.createElement('vturb-smartplayer', { id: player.id, style: { display: 'block', margin: '0 auto', width: '100%' } })
          : <div id={player.id} style={{ position: 'relative', width: '100%' }} />}
        {previewMode && seconds > 0 && (
          <p className="mt-3 text-center text-[12px] text-slate-400">
            Vista previa: en la página publicada lo de abajo aparece en el segundo {fmtSeconds(seconds)} del video.
          </p>
        )}
      </div>
    </section>
  );
}
