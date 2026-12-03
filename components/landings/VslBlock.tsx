'use client';

// Sales video (vturb) at the very top of a landing. While it plays, the rest of the page can stay hidden and appear
// at the second the seller chose (usually when the video says the price): vturb's own "displayHiddenElements"
// shows everything with the VSL_HIDE class at that second of the video. If the player never reports ready (old
// player, blocked script), the page appears that many seconds after it opened, so a sale is never lost.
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
    let handled = false;
    const onReady = (e: Event) => {
      const el = ((e as CustomEvent).detail?.player as any) || document.querySelector('vturb-smartplayer');
      if (handled || !el || typeof el.displayHiddenElements !== 'function') return;
      handled = true;
      try {
        el.displayHiddenElements(seconds, [`.${VSL_HIDE}`], { persist: true });
      } catch {
        handled = false;
      }
    };
    document.addEventListener('player:ready', onReady);
    // The player didn't take over: count from when the page opened.
    const fallback = window.setTimeout(() => {
      if (!handled) show();
    }, seconds * 1000);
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
