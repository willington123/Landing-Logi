'use client';

// Integraciones, first screen: every connection with its logo and whether it is connected. Each one opens its own page
// (/integrations?tab=<id>), so there is only one thing to set up on the screen.
import React from 'react';
import Link from 'next/link';
import { BookOpen, CheckCircle2, ChevronRight, CircleAlert } from 'lucide-react';
import BrandLogo, { type Brand } from '@/components/integrations/BrandLogo';
import type { IntegrationsInfo } from '@/components/integrations/Connections';

export interface Module {
  id: Brand;
  name: string;
  text: string;
  guide?: string; // section of /integrations/guia
}
export const MODULES: Record<Brand, Module> = {
  whatsapp: { id: 'whatsapp', name: 'WhatsApp', text: 'Confirma pedidos y responde a tus clientes.', guide: 'whatsapp' },
  meta: { id: 'meta', name: 'Meta Ads', text: 'Gasto y resultados de tus anuncios.', guide: 'meta' },
  pixels: { id: 'pixels', name: 'Píxeles', text: 'Reporta tus ventas a Facebook y TikTok.' },
  tiktok: { id: 'tiktok', name: 'TikTok', text: 'Token general de eventos.', guide: 'tiktok' },
  shopify: { id: 'shopify', name: 'Shopify', text: 'Trae tus pedidos y carritos abandonados.', guide: 'shopify' },
  dropi: { id: 'dropi', name: 'Dropi', text: 'Envía tus pedidos y trae la guía.', guide: 'dropi' },
  hoko: { id: 'hoko', name: 'Hoko', text: 'Envía tus pedidos y trae la guía.', guide: 'hoko' },
  pregona: { id: 'pregona', name: 'Pregona', text: 'Pasa tus pedidos para que salgan con guía.', guide: 'pregona' },
  logigho: { id: 'logigho', name: 'LogiGho', text: 'Avisa cada cambio de la guía.', guide: 'logigho' },
  vapi: { id: 'vapi', name: 'Llamadas con IA', text: 'Vapi llama y confirma cada pedido.', guide: 'vapi' },
  celular: { id: 'celular', name: 'Tu celular', text: 'Llama a tus clientes con tu propia SIM.', guide: 'celular' },
  ia: { id: 'ia', name: 'Asistente con IA', text: 'Responde los chats y vende por ti.' },
  mcp: { id: 'mcp', name: 'Konnexa en Claude', text: 'Pregúntale a Claude por tus pedidos.', guide: 'mcp' },
  api: { id: 'api', name: 'API de conversaciones', text: 'Deja que otro programa lea tus chats.' },
};

const GROUPS: [string, Brand[]][] = [
  ['Ventas y mensajes', ['whatsapp', 'shopify']],
  ['Envíos', ['dropi', 'hoko', 'pregona', 'logigho']],
  ['Publicidad', ['meta', 'pixels', 'tiktok']],
  ['Llamadas e inteligencia artificial', ['vapi', 'celular', 'ia', 'mcp']],
  ['Otros programas', ['api']],
];

// The names of the tabs before each connection had its own page (saved links).
const OLD: Record<string, Brand | null> = { all: null, envios: null, tiendas: 'shopify', voz: 'vapi' };
export function moduleOf(tab: string | null): Brand | null {
  if (!tab || tab === 'pixels') return null;
  const has = (o: object) => Object.prototype.hasOwnProperty.call(o, tab);
  return has(OLD) ? OLD[tab] : has(MODULES) ? (tab as Brand) : null;
}

type State = { tone: 'on' | 'warn' | 'off' | 'free'; text: string };
const on = (yes?: boolean, text = 'Conectado'): State => (yes ? { tone: 'on', text } : { tone: 'off', text: 'Sin conectar' });

export function stateOf(id: Brand, i: IntegrationsInfo): State {
  const a = i.apps;
  switch (id) {
    case 'whatsapp':
      if (i.whatsapp.coexist?.disconnected) return { tone: 'warn', text: 'Se desconectó' };
      return on(i.whatsapp.connected, i.whatsapp.displayPhone || 'Conectado');
    case 'meta':
      return i.metaAds.pending ? { tone: 'warn', text: 'Elige la cuenta' } : on(i.metaAds.connected);
    case 'pixels':
      return a?.pixels ? { tone: 'on', text: a.pixels === 1 ? '1 píxel' : `${a.pixels} píxeles` } : { tone: 'off', text: 'Sin píxeles' };
    case 'tiktok':
      return on(i.tiktok?.connected);
    case 'vapi':
      return on(i.vapi.connected);
    case 'api':
      return on(a?.api, 'Con llaves');
    case 'celular':
      return { tone: 'free', text: 'No hay que conectar nada' };
    case 'ia':
      if (i.anthropic.saver) return { tone: 'warn', text: 'Modo económico' };
      return i.anthropic.connected ? { tone: 'on', text: 'Incluido' } : { tone: 'warn', text: i.anthropic.usedUp ? 'Sin respuestas' : 'No disponible' };
    default:
      return on(a?.[id]);
  }
}

export function StateMark({ state }: { state: State }) {
  if (state.tone === 'on')
    return (
      <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-emerald-700">
        <CheckCircle2 className="w-3.5 h-3.5" /> {state.text}
      </span>
    );
  if (state.tone === 'warn')
    return (
      <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-amber-800">
        <CircleAlert className="w-3.5 h-3.5" /> {state.text}
      </span>
    );
  return <span className="text-[12.5px] text-slate-500">{state.text}</span>;
}

export default function IntegrationsHome({ info }: { info: IntegrationsInfo }) {
  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
        <p className="text-sm text-slate-600">Toca una para conectarla o cambiarla. Las claves se guardan cifradas.</p>
        <Link href="/integrations/guia" className="self-start shrink-0 inline-flex items-center gap-1.5 min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-800 hover:border-slate-300">
          <BookOpen className="w-4 h-4" /> Guía paso a paso
        </Link>
      </div>
      {GROUPS.map(([title, ids]) => {
        // TikTok's store-wide token is from before Píxeles: it only shows while connected.
        const list = ids.filter((id) => id !== 'tiktok' || info.tiktok?.connected);
        return (
          <section key={title}>
            <h2 className="text-[14px] font-semibold text-slate-900">{title}</h2>
            <ul className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {list.map((id) => {
                const m = MODULES[id];
                return (
                  <li key={id}>
                    <Link
                      href={id === 'pixels' ? '/pixeles' : `/integrations?tab=${id}`}
                      className="h-full flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-navy"
                    >
                      <BrandLogo brand={id} className="w-12 h-12" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-[15px] font-semibold text-slate-900">{m.name}</span>
                        <span className="block text-[13px] text-slate-600">{m.text}</span>
                        <span className="block mt-0.5">
                          <StateMark state={stateOf(id, info)} />
                        </span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
