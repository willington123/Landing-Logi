'use client';

// What the panel shows while something loads. Never makes anyone wait: all of it only appears after a moment (.kx-late in
// globals.css), so quick loads show nothing, and it leaves as soon as the content is ready. Not for landings.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

type Shape = 'list' | 'cards' | 'table' | 'stats' | 'chat' | 'form' | 'rows';

// One loader often follows another (the outline of the next module, then that module's own). The second one goes on with
// the first one's wait, so nothing blinks in between.
const WAIT = 350;
let last = { start: 0, end: 0 };
const useCommit = typeof window === 'undefined' ? useEffect : useLayoutEffect;
function useWait(already = false) {
  const ref = useRef<HTMLDivElement>(null);
  useCommit(() => {
    const now = Date.now();
    const start = already ? now - WAIT : now - last.end < 200 ? last.start : now;
    // Below zero, the fade-in is already over.
    if (start !== now) ref.current?.style.setProperty('--kx-wait', `${WAIT - (now - start)}ms`);
    return () => {
      last = { start, end: Date.now() };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

const Bone = ({ className = '' }: { className?: string }) => <div className={`kx-bone ${className}`} />;
const box = 'bg-white rounded-2xl border border-slate-200/80';
const times = (n: number, f: (i: number) => React.ReactNode) => Array.from({ length: n }, (_, i) => f(i));

function Rows({ n, thumb }: { n: number; thumb?: boolean }) {
  return (
    <div className="divide-y divide-slate-100">
      {times(n, (i) => (
        <div key={i} className="flex items-center gap-3 py-3.5">
          <Bone className={thumb ? 'w-11 h-11 rounded-xl shrink-0' : 'w-9 h-9 rounded-full shrink-0'} />
          <div className="flex-1 space-y-2">
            <Bone className={`h-3 ${['w-2/5', 'w-1/3', 'w-1/2'][i % 3]}`} />
            <Bone className={`h-2.5 ${['w-3/5', 'w-2/3', 'w-1/2'][i % 3]}`} />
          </div>
          <Bone className="h-6 w-16 rounded-full shrink-0" />
        </div>
      ))}
    </div>
  );
}
const Tiles = () => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
    {times(4, (i) => (
      <div key={i} className={`${box} p-4 space-y-3`}>
        <Bone className="h-2.5 w-1/2" />
        <Bone className="h-6 w-2/3" />
      </div>
    ))}
  </div>
);

/** The outline of what is coming. rows: how many lines, for the shapes made of them. */
export function Skeleton({ shape = 'list', rows = 5, className = '', already }: { shape?: Shape; rows?: number; className?: string; already?: boolean }) {
  const ref = useWait(already);
  let body: React.ReactNode;
  if (shape === 'stats')
    body = (
      <div className="space-y-4">
        <Tiles />
        <div className={`${box} p-5 space-y-4`}>
          <Bone className="h-3 w-40" />
          <div className="flex items-end gap-2 h-44">
            {times(12, (i) => (
              <Bone key={i} className={`flex-1 ${['h-1/3', 'h-1/2', 'h-2/3', 'h-2/5', 'h-4/5', 'h-3/5'][i % 6]}`} />
            ))}
          </div>
        </div>
      </div>
    );
  else if (shape === 'cards')
    body = (
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {times(6, (i) => (
          <div key={i} className={`${box} p-4 space-y-3`}>
            <Bone className="h-28 rounded-xl" />
            <Bone className="h-3 w-3/5" />
            <Bone className="h-2.5 w-4/5" />
          </div>
        ))}
      </div>
    );
  else if (shape === 'table')
    body = (
      <div className="space-y-4">
        <Tiles />
        <div className={`${box} px-5 py-2`}>
          <Rows n={rows} />
        </div>
      </div>
    );
  else if (shape === 'chat')
    body = (
      <div className={`${box} h-full min-h-[420px] flex overflow-hidden`}>
        <div className="w-full md:w-80 md:border-r border-slate-100 px-4 py-2">
          <Rows n={8} />
        </div>
        <div className="hidden md:flex flex-1 flex-col justify-end gap-3 p-6">
          {['w-1/3', 'w-2/5 self-end', 'w-1/4', 'w-1/2 self-end'].map((w) => (
            <Bone key={w} className={`h-10 rounded-2xl ${w}`} />
          ))}
        </div>
      </div>
    );
  else if (shape === 'rows') body = <Rows n={rows} />;
  else if (shape === 'form')
    body = (
      <div className={`${box} p-5 sm:p-6 space-y-6`}>
        {times(4, (i) => (
          <div key={i} className="space-y-2.5">
            <Bone className="h-3 w-32" />
            <Bone className="h-10 rounded-xl" />
          </div>
        ))}
      </div>
    );
  else
    body = (
      <div className={`${box} px-5 py-2`}>
        <Rows n={rows} />
      </div>
    );
  return (
    <div ref={ref} role="status" className={`kx-late ${className}`}>
      <span className="sr-only">Cargando…</span>
      <div aria-hidden="true" className={shape === 'chat' ? 'h-full' : undefined}>
        {body}
      </div>
    </div>
  );
}

/** Konnexa's logo with a light going around it: for opening the panel or a full screen, not for every click. */
export function BrandLoader({ text, className = 'py-24' }: { text?: string; className?: string }) {
  const ref = useWait();
  return (
    <div ref={ref} role="status" className={`kx-late flex flex-col items-center justify-center gap-4 ${className}`}>
      <div className="relative w-20 h-20 flex items-center justify-center">
        <span className="kx-orbit absolute inset-0 rounded-full" aria-hidden="true" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/konnexa-icon.png" alt="" className="kx-breathe w-9 h-9 object-contain" />
      </div>
      {text ? <p className="text-[13px] font-medium text-slate-500">{text}</p> : <span className="sr-only">Cargando…</span>}
    </div>
  );
}

// Inicio waits twice in a row (the account, then the day's figures): the logo for both the first time, then the outline.
let opened = false;
export function HomeLoader() {
  const [first] = useState(() => !opened);
  useEffect(
    () => () => {
      opened = true;
    },
    [],
  );
  return first ? <BrandLoader text="Preparando tu día…" /> : <Skeleton shape="table" />;
}

const PAGES: Record<string, [string, Shape]> = {
  '/dashboard': ['Inicio', 'table'],
  '/landings': ['Landing pages', 'cards'],
  '/productos': ['Productos', 'list'],
  '/inventario': ['Inventario', 'list'],
  '/orders': ['Pedidos', 'table'],
  '/agenda': ['Agenda', 'table'],
  '/reservas': ['Página de reservas', 'form'],
  '/turno': ['Modo turno', 'form'],
  '/llamadas': ['Llamadas', 'form'],
  '/voice-ai': ['Llamadas IA', 'table'],
  '/crm': ['Mensajes', 'chat'],
  '/novedades': ['Novedades', 'list'],
  '/oficina': ['Oficina', 'stats'],
  '/asesores': ['Asesores', 'table'],
  '/plantillas': ['Plantillas', 'cards'],
  '/creativos': ['Creativos', 'stats'],
  '/pixeles': ['Píxeles', 'list'],
  '/rentabilidad': ['Rentabilidad', 'stats'],
  '/automations': ['Automatizaciones', 'cards'],
  '/envios': ['Envíos masivos', 'list'],
  '/analytics': ['Analíticas', 'stats'],
  '/entregas': ['Entregas', 'stats'],
  '/integrations': ['Integraciones', 'cards'],
  '/equipo': ['Equipo', 'list'],
  '/plan': ['Plan y pagos', 'cards'],
  '/settings': ['Configuración', 'form'],
  '/tiendas': ['Mis tiendas', 'cards'],
  '/admin': ['Admin plataforma', 'table'],
};

/** Which module a link opens, if it's one of the panel's and not the one on screen. */
export function moduleOf(e: MouseEvent): string | null {
  const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  if ((a.target && a.target !== '_self') || a.hasAttribute('download') || a.origin !== window.location.origin) return null;
  return a.pathname !== window.location.pathname && PAGES[a.pathname] ? a.pathname : null;
}

/** Covers the page being left with the outline of the next one, when it takes a moment to arrive (see Sidebar). */
export function NextPage({ path }: { path: string }) {
  const page = PAGES[path];
  if (!page) return null;
  return (
    <div className="fixed inset-0 lg:left-[248px] z-[25] bg-slate-50 overflow-hidden">
      <div className="h-16 border-b border-slate-200/70 flex items-center px-4 sm:px-6 lg:px-8">
        <p className="text-[17px] font-semibold text-slate-900 tracking-tight pl-10 lg:pl-0">{page[0]}</p>
      </div>
      <div className={page[1] === 'chat' ? 'p-3 md:p-4 h-[calc(100%-128px)] lg:h-[calc(100%-64px)]' : 'px-4 sm:px-6 lg:px-8 py-6 lg:py-8 max-w-[1280px] mx-auto'}>
        <Skeleton shape={page[1]} rows={7} already className={page[1] === 'chat' ? 'h-full' : ''} />
      </div>
    </div>
  );
}
