'use client';

// Search from any page (header, or Ctrl/⌘ K): orders by number, customer, phone or guide, and chats, in all the
// stores of the person. Choosing a result opens that order or that chat.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { Loader2, MessageSquare, Search, ShoppingBag, X } from 'lucide-react';
import { chatOrgHeaders, fetchInboxStores, readSelection, saveSelection, storeColor } from '@/lib/inbox-stores';
import { chatLink, OPEN_LINK_EVENT, orderLink, parseSearch, type ChatHit, type OrderHit } from '@/lib/global-search';
import { orderStatusName } from '@/lib/order-status';
import { CHANNEL_LABEL, chatChannel, isSocialChat } from '@/lib/social';

type Store = { id: string; name: string; current: boolean };
type Hit = { key: string; store: Store; at: string } & ({ kind: 'order'; order: OrderHit } | { kind: 'chat'; chat: ChatHit });
type Results = { q: string; hits: Hit[]; failed: string[]; error: string };

const EMPTY: Results = { q: '', hits: [], failed: [], error: '' };
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: '2-digit' }) : '');

export default function GlobalSearch() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Buscar pedido o cliente"
        title="Buscar pedido o cliente (Ctrl K)"
        className="h-10 w-10 md:h-9 md:w-64 md:px-3 rounded-lg md:bg-white md:border border-slate-200 text-slate-500 hover:border-slate-300 hover:text-slate-700 transition flex items-center justify-center md:justify-start gap-2 text-[13px]"
      >
        <Search className="w-5 h-5 md:w-4 md:h-4 shrink-0" />
        <span className="hidden md:inline truncate">Buscar pedido o cliente</span>
        <kbd className="hidden md:inline ml-auto text-[11px] font-sans text-slate-400">Ctrl K</kbd>
      </button>
      {open && createPortal(<SearchDialog onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Results>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const typed = parseSearch(q);

  useEffect(() => {
    if (!parseSearch(q).valid) {
      setRes(EMPTY);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(async () => {
      const found = await fetchInboxStores();
      const stores: Store[] = found.length ? found : [{ id: '', name: '', current: true }];
      const answers = await Promise.allSettled(
        stores.map(async (s) => {
          const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { cache: 'no-store', signal: ctrl.signal, headers: s.current ? {} : chatOrgHeaders(s.id) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok || !d.success) throw new Error(d.error || `HTTP ${r.status}`);
          return d as { orders: OrderHit[]; chats: ChatHit[] };
        }),
      );
      if (ctrl.signal.aborted) return;
      const orders: Hit[] = [];
      const chats: Hit[] = [];
      const failed: string[] = [];
      let error = '';
      answers.forEach((a, i) => {
        const store = stores[i];
        if (a.status === 'rejected') {
          failed.push(store.name);
          error = a.reason?.message || 'Error';
          return;
        }
        a.value.orders.forEach((order) => orders.push({ kind: 'order', key: `o:${store.id}:${order.id}`, store, at: order.createdAt || '', order }));
        a.value.chats.forEach((chat) => chats.push({ kind: 'chat', key: `c:${store.id}:${chat.id}`, store, at: chat.at || '', chat }));
      });
      const newest = (a: Hit, b: Hit) => b.at.localeCompare(a.at);
      setRes({ q, hits: [...orders.sort(newest).slice(0, 12), ...chats.sort(newest).slice(0, 12)], failed, error: failed.length === stores.length ? error : '' });
      setActive(0);
      setLoading(false);
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const go = (h: Hit) => {
    // Pedidos and Mensajes show the chosen stores: the one of this result joins them.
    const sel = readSelection();
    if (sel && h.store.id && !sel.includes(h.store.id)) saveSelection([...sel, h.store.id]);
    const url = h.kind === 'order' ? orderLink(h.order.id, h.store.id) : chatLink(h.chat.id, h.store.id);
    onClose();
    if (pathname === url.split('?')[0]) {
      window.history.replaceState(null, '', url);
      window.dispatchEvent(new Event(OPEN_LINK_EVENT));
    } else router.push(url);
  };

  const { hits } = res;
  const current = res.q === q; // what is shown answers what is typed
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (hits.length) setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === 'Enter' && current && hits[active]) {
      e.preventDefault();
      go(hits[active]);
    }
  };
  const severalStores = new Set(hits.map((h) => h.store.id)).size > 1 || hits.some((h) => !h.store.current);

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/50 sm:p-4 sm:pt-[10vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={onKey}>
      <div role="dialog" aria-modal="true" aria-label="Buscar" className="bg-white h-full sm:h-auto sm:max-h-[70vh] sm:max-w-xl mx-auto sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2 px-4 border-b border-slate-200">
          {loading ? <Loader2 className="w-5 h-5 text-slate-400 animate-spin shrink-0" /> : <Search className="w-5 h-5 text-slate-400 shrink-0" />}
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nombre, celular, pedido o guía"
            aria-label="Nombre, celular, número de pedido o guía"
            autoComplete="off"
            enterKeyHint="search"
            className="flex-1 min-w-0 h-14 text-base text-slate-900 placeholder:text-slate-400 bg-transparent outline-none focus:outline-none focus:ring-0 border-0"
          />
          <button type="button" onClick={onClose} aria-label="Cerrar" className="h-10 w-10 -mr-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div ref={list} role="listbox" aria-label="Resultados" className="flex-1 overflow-y-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {!typed.valid && <p className="px-3 py-6 text-sm text-slate-500 text-center">Escribe al menos 3 letras o números.</p>}
          {typed.valid && current && res.error && <p className="px-3 py-6 text-sm text-red-600 text-center">No se pudo buscar. {res.error}</p>}
          {typed.valid && current && !res.error && !hits.length && <p className="px-3 py-6 text-sm text-slate-500 text-center">No hay pedidos ni chats con «{typed.text}».</p>}
          {typed.valid &&
            hits.map((h, i) => (
              <React.Fragment key={h.key}>
                {(i === 0 || hits[i - 1].kind !== h.kind) && <p className="px-3 pt-2 pb-1 text-[12px] font-semibold text-slate-500">{h.kind === 'order' ? 'Pedidos' : 'Chats'}</p>}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(h)}
                  className={`w-full text-left flex items-start gap-3 px-3 py-2.5 rounded-xl ${i === active ? 'bg-slate-100' : ''}`}
                >
                  {h.kind === 'order' ? <ShoppingBag className="w-5 h-5 mt-0.5 text-slate-400 shrink-0" /> : <MessageSquare className="w-5 h-5 mt-0.5 text-slate-400 shrink-0" />}
                  <span className="flex-1 min-w-0">
                    <span className="flex items-baseline gap-2">
                      <span className="font-medium text-sm text-slate-900 truncate">{h.kind === 'order' ? h.order.customerName || h.order.phone : h.chat.name || (isSocialChat(h.chat.id) ? CHANNEL_LABEL[chatChannel(h.chat.id)] : `+${h.chat.id}`)}</span>
                      {severalStores && <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded truncate max-w-[110px] shrink-0 ${storeColor(h.store.id)}`}>{h.store.name}</span>}
                      <span className="ml-auto text-[12px] text-slate-500 shrink-0">{day(h.at)}</span>
                    </span>
                    <span className="block text-[13px] text-slate-500 truncate">
                      {h.kind === 'order'
                        ? [h.order.orderNumber, h.order.productName, h.order.city, h.order.trackingNumber && `Guía ${h.order.trackingNumber}`].filter(Boolean).join(' · ')
                        : [!isSocialChat(h.chat.id) && h.chat.name && `+${h.chat.id}`, h.chat.lastMessage].filter(Boolean).join(' · ')}
                    </span>
                    {h.kind === 'order' && (
                      <span className="block text-[13px] text-slate-700">
                        {orderStatusName(h.order.status)} · ${h.order.totalAmount.toLocaleString('es-CO')}
                      </span>
                    )}
                  </span>
                </button>
              </React.Fragment>
            ))}
          {current && !res.error && res.failed.length > 0 && <p className="px-3 py-2 text-[13px] text-amber-700">No se pudo buscar en {res.failed.join(', ')}.</p>}
        </div>
      </div>
    </div>
  );
}
