'use client';

// Big animated alert inside Konnexa when a notice arrives while the panel is open (the service worker forwards
// every push to the open tabs): "💰 ¡Nuevo pedido!" with a cha-ching, or a customer who needs a person.
// Only on devices with "Avisos en este dispositivo" on. Each alert closes by itself after a few seconds.

import React, { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { playHandoffSound, playMessageSound, playOrderSound, soundOn } from '@/lib/notify';

type Kind = 'call' | 'order' | 'test' | 'handoff' | 'message';
interface Alert {
  id: number;
  kind: Kind;
  title: string;
  body: string;
  url: string;
}

const LOOK: Record<Kind, { emoji: string; ring: string; bg: string; action: string; ms: number }> = {
  order: { emoji: '💰', ring: 'ring-emerald-300', bg: 'from-emerald-500 to-teal-600', action: 'Ver pedido', ms: 12000 },
  test: { emoji: '💰', ring: 'ring-emerald-300', bg: 'from-emerald-500 to-teal-600', action: 'Ver pedidos', ms: 12000 },
  handoff: { emoji: '🙋', ring: 'ring-amber-300', bg: 'from-amber-500 to-orange-600', action: 'Responder', ms: 12000 },
  call: { emoji: '📞', ring: 'ring-emerald-300', bg: 'from-emerald-500 to-teal-600', action: 'Llamar', ms: 60000 },
  message: { emoji: '💬', ring: 'ring-sky-300', bg: 'from-sky-500 to-blue-600', action: 'Responder', ms: 7000 },
};

const STYLES = `
@keyframes kxDrop { 0% { transform: translateY(-120%) scale(.9); opacity: 0 } 60% { transform: translateY(8px) scale(1.02); opacity: 1 } 100% { transform: none } }
@keyframes kxWiggle { 0%, 100% { transform: rotate(0) scale(1) } 20% { transform: rotate(-14deg) scale(1.2) } 40% { transform: rotate(12deg) scale(1.2) } 60% { transform: rotate(-8deg) scale(1.1) } 80% { transform: rotate(5deg) } }
@keyframes kxBar { from { transform: scaleX(1) } to { transform: scaleX(0) } }
@keyframes kxSpark { 0% { transform: translate(0, 0) scale(0); opacity: 1 } 100% { transform: translate(var(--x), var(--y)) scale(1); opacity: 0 } }
.kx-drop { animation: kxDrop .55s cubic-bezier(.2, .9, .3, 1.2) both }
.kx-wiggle { animation: kxWiggle 1s ease-in-out 2 }
.kx-bar { animation: kxBar linear both; transform-origin: left }
.kx-spark { animation: kxSpark .9s ease-out both }
@media (prefers-reduced-motion: reduce) { .kx-drop, .kx-wiggle, .kx-spark { animation: none !important } }
`;

const SPARKS = [
  ['-70px', '-30px'],
  ['60px', '-40px'],
  ['-40px', '40px'],
  ['80px', '20px'],
  ['0px', '-60px'],
  ['-90px', '10px'],
  ['30px', '55px'],
  ['95px', '-15px'],
];

export default function LiveAlerts() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const router = useRouter();
  const path = usePathname();
  const close = useCallback((id: number) => setAlerts((a) => a.filter((x) => x.id !== id)), []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (!d || d.type !== 'konnexa-push') return;
      const kind: Kind = (['call', 'order', 'test', 'handoff', 'message'] as Kind[]).includes(d.kind) ? d.kind : 'message';
      // The inbox already rings and shows new messages while it is open.
      if (kind === 'message' && window.location.pathname.startsWith('/crm')) return;
      const id = Date.now() + Math.random();
      setAlerts((a) => [...a.slice(-2), { id, kind, title: String(d.title || 'Konnexa'), body: String(d.body || ''), url: String(d.url || '/') }]);
      if (soundOn()) (kind === 'order' || kind === 'test' ? playOrderSound : kind === 'handoff' || kind === 'call' ? playHandoffSound : playMessageSound)();
      try {
        if (kind === 'order' || kind === 'test') navigator.vibrate?.([300, 100, 300]);
      } catch {}
      setTimeout(() => close(id), LOOK[kind].ms);
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [close]);

  if (!alerts.length) return null;
  return (
    <div className="fixed inset-x-0 top-3 z-[150] flex flex-col items-center gap-2 px-3 pointer-events-none" aria-live="assertive">
      <style>{STYLES}</style>
      {alerts.map((a) => {
        const l = LOOK[a.kind];
        const big = a.kind === 'order' || a.kind === 'test';
        return (
          <div key={a.id} role="alert" className={`kx-drop pointer-events-auto relative w-full max-w-md overflow-hidden rounded-2xl bg-gradient-to-br ${l.bg} text-white shadow-2xl ring-4 ${l.ring}`}>
            <div className="flex items-center gap-3 p-4">
              <span className="relative shrink-0">
                <span className={`kx-wiggle flex items-center justify-center rounded-2xl bg-white/20 ${big ? 'w-14 h-14 text-[34px]' : 'w-11 h-11 text-[24px]'}`}>{l.emoji}</span>
                {big &&
                  SPARKS.map(([x, y], k) => (
                    <span key={k} className="kx-spark absolute left-1/2 top-1/2 text-[14px]" style={{ ['--x' as any]: x, ['--y' as any]: y, animationDelay: `${k * 40}ms` }}>
                      {k % 2 ? '✨' : '💵'}
                    </span>
                  ))}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`font-extrabold leading-tight ${big ? 'text-[19px]' : 'text-[15px]'}`}>{a.title.startsWith(l.emoji) ? a.title.slice(l.emoji.length).trim() : a.title}</p>
                {a.body && <p className="mt-0.5 text-[13px] text-white/90 line-clamp-2">{a.body}</p>}
                <button
                  type="button"
                  onClick={() => {
                    close(a.id);
                    if (a.kind === 'call') window.location.href = a.url; // on Llamadas only the part after # changes
                    else if (path !== a.url) router.push(a.url);
                  }}
                  className="mt-2 h-8 px-3 rounded-lg bg-white text-[12.5px] font-bold text-slate-900 hover:bg-white/90"
                >
                  {l.action}
                </button>
              </div>
              <button type="button" onClick={() => close(a.id)} aria-label="Cerrar aviso" className="self-start rounded-full p-1 text-white/80 hover:bg-white/15 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <span className="kx-bar absolute bottom-0 left-0 h-1 w-full bg-white/60" style={{ animationDuration: `${l.ms}ms` }} />
          </div>
        );
      })}
    </div>
  );
}
