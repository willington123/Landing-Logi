'use client';

// Pedidos: rest the mouse on an order and its WhatsApp chat shows beside the pointer, to read without leaving the
// list. It only reads: the chat stays unread, and nobody sees you in it. Not on touch screens.
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ArrowRight, Loader2, MessageCircle } from 'lucide-react';
import { orderDate } from '@/components/orders/OrderDate';
import { orderOrgHeaders } from '@/lib/inbox-stores';
import { normalizePhone } from '@/lib/phone';
import type { OrderItem } from '@/lib/types';

export interface Msg {
  id: string;
  direction: 'in' | 'out';
  type: string;
  body: string;
  status: string | null;
  created_at: string;
  media?: { kind: string; caption?: string } | null;
  transcript?: string | null;
}
type Chat = { messages: Msg[]; lastIn: string | null } | { error: string } | null;

export interface ChatPeekHandle {
  props: (o: OrderItem) => Pick<React.HTMLAttributes<HTMLElement>, 'onMouseMove' | 'onMouseLeave' | 'onMouseDown'>;
}

const REST_MS = 450; // the pointer stays still this long
const LEAVE_MS = 250; // time to move from the order to the chat
const FRESH_MS = 30_000;
const WIDTH = 360;
const MEDIA: Record<string, string> = { image: '📷 Foto', audio: '🎤 Nota de voz', video: '🎬 Video', document: '📄 Documento', sticker: 'Sticker' };

// Where the confirmation went, else where they wrote from, else the order's phone.
export const chatIdOf = (o: OrderItem) => (o.whatsapp?.to || o.whatsappFrom || normalizePhone(o.phone || '')).replace(/\D/g, '');

const textOf = (m: Msg) => (m.media ? [MEDIA[m.media.kind] || 'Archivo', m.transcript ? `«${m.transcript}»` : m.media.caption].filter(Boolean).join(' · ') : m.body || 'Mensaje');

export function ChatBubbles({ messages }: { messages: Msg[] }) {
  return (
    <>
      {messages.map((m) => (
        <div key={m.id} className={`flex ${m.direction === 'out' ? 'justify-end' : 'justify-start'}`}>
          <div className={`max-w-[85%] rounded-xl px-3 py-2 text-[13px] text-slate-800 ${m.direction === 'out' ? 'bg-sky-100' : 'bg-white ring-1 ring-slate-200'}`}>
            <p className="whitespace-pre-wrap break-words">{textOf(m)}</p>
            <p className="mt-0.5 text-right text-[10.5px] text-slate-500">
              {m.status === 'failed' && <span className="font-semibold text-red-600">No le llegó · </span>}
              {orderDate(m.created_at)}
            </p>
          </div>
        </div>
      ))}
    </>
  );
}

const ChatPeek = forwardRef<ChatPeekHandle>(function ChatPeek(_props, ref) {
  const [open, setOpen] = useState<{ order: OrderItem; id: string; x: number; y: number } | null>(null);
  const [chat, setChat] = useState<Chat>(null);
  const cache = useRef(new Map<string, { at: number; chat: Chat }>());
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const current = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);

  const close = useCallback(() => {
    clearTimeout(timer.current);
    current.current = null;
    setOpen(null);
  }, []);
  const later = (fn: () => void, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };

  const show = async (order: OrderItem, id: string, x: number, y: number) => {
    const key = `${order._org || ''}|${id}`;
    const hit = cache.current.get(key);
    const fresh = hit && Date.now() - hit.at < FRESH_MS;
    current.current = `${key}|${order.id}`;
    setOpen({ order, id, x, y });
    setChat(fresh ? hit.chat : null);
    if (fresh) return;
    let next: Chat;
    try {
      const r = await fetch(`/api/whatsapp/conversations/${encodeURIComponent(id)}/messages?peek=1`, { cache: 'no-store', headers: orderOrgHeaders(order) });
      const d = await r.json().catch(() => ({}));
      next = d.success ? { messages: d.messages, lastIn: d.lastIn } : r.status === 404 ? { messages: [], lastIn: null } : { error: d.error || 'No se pudo cargar el chat.' };
    } catch {
      next = { error: 'No se pudo cargar el chat. Revisa tu conexión.' };
    }
    if (!('error' in next)) cache.current.set(key, { at: Date.now(), chat: next });
    if (current.current === `${key}|${order.id}`) setChat(next);
  };

  useImperativeHandle(ref, () => ({
    props: (o) => ({
      onMouseMove: (e) => {
        const id = chatIdOf(o);
        // Not over what is there to be pressed.
        if ((e.target as HTMLElement).closest('input, button, select, a, label') || !window.matchMedia('(hover: hover)').matches || e.buttons || id.length < 8) return later(close, LEAVE_MS);
        if (current.current === `${o._org || ''}|${id}|${o.id}`) return clearTimeout(timer.current);
        const { clientX, clientY } = e;
        later(() => show(o, id, clientX, clientY), REST_MS);
      },
      onMouseLeave: () => later(close, LEAVE_MS),
      onMouseDown: close,
    }),
  }));

  useEffect(() => {
    if (!open) return;
    // Scrolling the list moves the order away from under the pointer.
    const onScroll = (e: Event) => !box.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Inside the screen, with the newest message in view.
  useLayoutEffect(() => {
    if (!open || !box.current) return;
    const h = box.current.offsetHeight;
    setTop(Math.max(12, Math.min(open.y - h / 2, window.innerHeight - h - 12)));
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [open, chat]);

  if (!open) return null;
  const { order, id, x } = open;
  const right = x + 24 + WIDTH + 12 <= window.innerWidth;
  const left = right ? x + 24 : Math.max(12, x - 24 - WIDTH);
  const messages = chat && 'messages' in chat ? chat.messages : [];
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={`Chat de ${order.customerName}`}
      onMouseEnter={() => clearTimeout(timer.current)}
      onMouseLeave={() => later(close, LEAVE_MS)}
      style={{ left, top, width: WIDTH }}
      className="fixed z-40 rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10 overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-slate-900 truncate">{order.customerName || 'Sin nombre'}</p>
          <p className="text-[11px] text-slate-500 truncate">
            {order.orderNumber}
            {chat && 'messages' in chat && messages.length > 0 && <> · {chat.lastIn ? `Escribió: ${orderDate(chat.lastIn)}` : <b className="font-semibold text-amber-700">El cliente no ha escrito</b>}</>}
          </p>
        </div>
        <Link href={`/crm?c=${encodeURIComponent(id)}${order._org ? `&org=${encodeURIComponent(order._org)}` : ''}`} className="shrink-0 text-xs font-semibold text-emerald-800 hover:underline inline-flex items-center gap-1">
          Ir al chat <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
      <div ref={list} className="max-h-[340px] overflow-y-auto overscroll-contain bg-slate-50 px-3 py-3 space-y-2">
        {!chat && (
          <p className="py-8 flex justify-center" aria-label="Cargando el chat">
            <Loader2 className="w-5 h-5 animate-spin text-slate-300" />
          </p>
        )}
        {chat && 'error' in chat && <p className="py-6 text-center text-[13px] text-slate-500">{chat.error}</p>}
        {chat && 'messages' in chat && !messages.length && (
          <p className="py-6 text-center text-[13px] text-slate-500">
            <MessageCircle className="w-5 h-5 mx-auto mb-1 text-slate-300" />
            Todavía no hay mensajes con este cliente.
          </p>
        )}
        <ChatBubbles messages={messages} />
      </div>
    </div>,
    document.body,
  );
});
export default ChatPeek;
