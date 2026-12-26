'use client';

// One card of Modo turno: what happened, what is needed to decide, and the buttons that solve it.
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Loader2, MapPin, Package, Send, SkipForward, Truck } from 'lucide-react';
import CallButton from '@/components/calls/CallButton';
import { BigCall } from '@/components/calls/CallQueue';
import { ChatBubbles, type Msg } from '@/components/orders/ChatPeek';
import NoveltyBox, { patchNovelty } from '@/components/orders/NoveltyBox';
import { CALL_OUTCOMES, type CallOutcome } from '@/lib/call-queue';
import { ago, WINDOW_MS } from '@/lib/home';
import { storeColor } from '@/lib/inbox-stores';
import { orderStatusName } from '@/lib/order-status';
import { officeMessage, type ShiftCard } from '@/lib/shift';

export interface CardResult {
  text: string;
  ok?: boolean; // false = it leaves the pile, but something has to be known
  count?: boolean; // false = somebody else had already done it
  confirmed?: boolean;
}
const money = (v: number) => `$${Math.round(v || 0).toLocaleString('es-CO')}`;
const small = 'min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 disabled:opacity-50';
const dark = 'min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50';
const SWIPE = 110;
// "5 min" → "5 minutos", for sentences.
const long = (iso: string) => {
  const t = ago(iso);
  const one = t.startsWith('1 ');
  return t === 'ahora' ? 'un momento' : t.replace(/ min$/, one ? ' minuto' : ' minutos').replace(/ h$/, one ? ' hora' : ' horas');
};

class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}
async function send(url: string, org: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json', ...(org ? { 'x-kx-org': org } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new ApiError(d.error || `HTTP ${res.status}`, res.status);
  return d;
}
const chatUrl = (c: ShiftCard, end: string) => `/api/whatsapp/conversations/${encodeURIComponent(c.chatId)}/${end}`;

function title(c: ShiftCard): string {
  if (c.kind === 'chat') return c.chat!.waiting ? `${c.name} lleva ${long(c.since)} esperando respuesta` : `La IA te pasó el chat de ${c.name}`;
  if (c.kind === 'novelty') return `No le pudieron entregar a ${c.name}`;
  if (c.kind === 'office') return `El paquete de ${c.name} está en la oficina`;
  const last = c.order!.teamCalls?.[0];
  if (last?.outcome === 'later') return `${c.name} pidió otra llamada`;
  return last ? `Vuelve a llamar a ${c.name}` : `Confirma el pedido de ${c.name}`;
}

export default function ShiftCardView({ card, leaving, onSolved, onLater }: { card: ShiftCard; leaving: 'solved' | 'aside' | null; onSolved: (r: CardResult) => void; onLater: () => void }) {
  const box = useRef<HTMLElement>(null);
  const start = useRef<{ x: number; y: number; id: number; on: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  const [out, setOut] = useState(1); // side it leaves to
  const o = card.order;

  // Sliding the card away (touch) is the same as "Después". Solving always takes a button.
  const down = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || leaving || (e.target as HTMLElement).closest('a, button, input, textarea, label, select, [data-still]')) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false };
  };
  const drag = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x;
    if (!s.on) {
      if (Math.abs(x) < 12 || Math.abs(x) < Math.abs(e.clientY - s.y) * 1.3) return;
      s.on = true;
      box.current?.setPointerCapture(e.pointerId);
    }
    setDx(x);
  };
  const up = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s?.on) return;
    const x = e.clientX - s.x;
    if (e.type === 'pointerup' && Math.abs(x) > SWIPE) {
      setOut(x > 0 ? 1 : -1);
      onLater();
    } else setDx(0);
  };

  return (
    <article
      ref={box}
      aria-label={title(card)}
      onPointerDown={down}
      onPointerMove={drag}
      onPointerUp={up}
      onPointerCancel={up}
      style={{ touchAction: 'pan-y', ...(dx && !leaving ? { transform: `translateX(${dx}px) rotate(${dx / 40}deg)` } : {}), ['--kx-aside' as string]: `${out * 80}%`, ['--kx-tilt' as string]: `${out * 6}deg` }}
      className={`relative rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-[0_8px_30px_-12px_rgba(15,23,42,0.18)] space-y-4 ${leaving === 'solved' ? 'kx-solved' : leaving === 'aside' ? 'kx-aside' : dx ? '' : 'kx-deal'}`}
    >
      <header className="flex items-start justify-between gap-3">
        <h2 className="text-[20px] sm:text-[22px] font-bold leading-snug text-slate-900 break-words min-w-0">{title(card)}</h2>
        {card.store && <span className={`mt-1 shrink-0 max-w-[8rem] truncate rounded px-1.5 py-0.5 text-[12px] font-semibold ${storeColor(card.org || 'current')}`}>{card.store}</span>}
      </header>

      {o && (
        <div className="space-y-1.5 text-[14px] text-slate-700">
          <p className="flex gap-2">
            <Package className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" aria-hidden />
            <span className="min-w-0 break-words">
              <b className="font-semibold text-slate-900 tabular-nums">{money(o.totalAmount)}</b>
              {[o.productName, card.kind === 'call' && o.comboName].filter(Boolean).map((t) => ` · ${t}`)}
              {card.kind === 'call' && o.units > 1 && !/unidad/i.test(o.comboName || '') ? ` · ${o.units} unidades` : ''}
            </span>
          </p>
          {card.kind === 'call' ? (
            <>
              <p className="flex gap-2">
                <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" aria-hidden />
                <span className="min-w-0 break-words">{[o.address, o.city, o.department].filter(Boolean).join(', ') || 'Sin dirección: pídesela'}</span>
              </p>
              {o.notes && <p className="text-[13px] text-slate-600 break-words">Nota: {o.notes}</p>}
              <p className="text-[13px] text-slate-600">
                {o.teamCalls?.[0] ? `Última llamada: ${CALL_OUTCOMES[o.teamCalls[0].outcome]?.label.toLowerCase()}, hace ${long(o.teamCalls[0].at)}, ${o.teamCalls[0].by}` : `Pidió hace ${long(o.createdAt)}`}
              </p>
            </>
          ) : (
            <p className="flex gap-2">
              <Truck className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" aria-hidden />
              <span className="min-w-0 break-words">
                {[o.carrier || 'Transportadora sin anotar', o.trackingNumber && `Guía ${o.trackingNumber}`, o.city].filter(Boolean).join(' · ')} · hace {long(card.since)}
              </span>
            </p>
          )}
          {card.novelty && <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-[14px] text-amber-950 break-words first-letter:uppercase">{card.novelty.text}</p>}
        </div>
      )}

      {card.kind === 'chat' && <ChatActions card={card} onSolved={onSolved} />}
      {card.kind === 'call' && <CallActions card={card} onSolved={onSolved} />}
      {card.kind === 'novelty' && <NoveltyActions card={card} onSolved={onSolved} />}
      {card.kind === 'office' && <OfficeActions card={card} onSolved={onSolved} />}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <button type="button" onClick={onLater} disabled={Boolean(leaving)} className={small}>
          <SkipForward className="w-4 h-4" /> Después
        </button>
        <span className="flex flex-wrap gap-x-4 text-[13px] font-semibold text-brand-navy">
          {card.orderId && (
            <Link href={`/orders?pedido=${encodeURIComponent(card.orderId)}${card.org ? `&org=${encodeURIComponent(card.org)}` : ''}`} className="min-h-10 inline-flex items-center hover:underline">
              Ver pedido
            </Link>
          )}
          {(card.kind === 'chat' || card.chatId.length >= 8) && (
            <Link href={`/crm?c=${encodeURIComponent(card.chatId)}${card.org ? `&org=${encodeURIComponent(card.org)}` : ''}`} className="min-h-10 inline-flex items-center gap-1 hover:underline">
              Ir al chat <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </span>
      </footer>
    </article>
  );
}

type Act = { card: ShiftCard; onSolved: (r: CardResult) => void };

// One request at a time, with its error on the card.
function useAct(onSolved: (r: CardResult) => void) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const run = async (id: string, fn: () => Promise<CardResult>) => {
    if (busy) return;
    setBusy(id);
    setError('');
    try {
      onSolved(await fn());
    } catch (e: any) {
      // Somebody got there first: it isn't pending anymore.
      if (e instanceof ApiError && e.status === 409 && id !== 'send') onSolved({ text: e.message, ok: false, count: false });
      else {
        setError(e?.message || 'No se pudo. Intenta otra vez.');
        setBusy('');
      }
    }
  };
  return { busy, run, note: error ? <p role="alert" className="text-[13px] text-red-700">{error}</p> : null };
}

function Reply({ value, onChange, onSend, busy, label, social }: { value: string; onChange: (v: string) => void; onSend: () => void; busy: boolean; label: string; social?: boolean }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onSend();
      }}
      className="space-y-2"
    >
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && value.trim()) onSend();
        }}
        rows={value.length > 120 ? 5 : 3}
        maxLength={4096}
        aria-label={label}
        placeholder={label}
        className="block w-full resize-y rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-[16px] sm:text-[14px] text-slate-900 placeholder:text-slate-500"
      />
      <button type="submit" disabled={busy || !value.trim()} className={`${dark} w-full sm:w-auto`}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} {social ? 'Enviar' : 'Enviar por WhatsApp'}
      </button>
    </form>
  );
}

function ChatActions({ card, onSolved }: Act) {
  const c = card.chat!;
  const social = !/^\d/.test(c.id);
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [lastIn, setLastIn] = useState(c.lastInboundAt);
  const [readError, setReadError] = useState('');
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const { busy, run, note } = useAct(onSolved);
  useEffect(() => {
    let on = true;
    send(chatUrl(card, 'messages?peek=1'), card.org, 'GET')
      .then((d) => {
        if (!on) return;
        setMessages((d.messages as Msg[]).slice(-6));
        setLastIn(d.lastIn || null);
      })
      .catch((e) => on && setReadError(e.message));
    return () => {
      on = false;
    };
    // Again when the customer writes something new; what is being typed stays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.pin]);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);
  const canText = Boolean(lastIn && Date.now() - new Date(lastIn).getTime() < WINDOW_MS);
  // A person has it now: it stops showing as "necesita tu ayuda".
  const taken = () => (c.handoff ? send(chatUrl(card, 'bot'), card.org, 'POST', { action: 'pause' }).catch(() => {}) : Promise.resolve());

  return (
    <div className="space-y-3">
      {c.handoff && c.note && <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-[14px] text-amber-950 break-words">{c.note}</p>}
      {c.order && (
        <p className="text-[14px] text-slate-700 break-words">
          <b className="font-semibold text-slate-900 tabular-nums">{money(c.order.total)}</b> · {c.order.product || c.order.number} · {orderStatusName(c.order.status)}
        </p>
      )}
      <div ref={list} data-still className="max-h-[280px] min-h-[96px] overflow-y-auto overscroll-contain rounded-xl bg-slate-50 p-3 space-y-2">
        {messages ? (
          <ChatBubbles messages={messages} />
        ) : readError ? (
          <p className="py-5 text-center text-[13px] text-slate-600">{readError}</p>
        ) : (
          <p className="py-6 flex justify-center" role="status" aria-label="Cargando el chat">
            <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
          </p>
        )}
      </div>
      {canText ? null : (
        <p className="text-[13px] text-slate-700">
          {social ? 'Pasaron más de 24 horas: solo puedes escribirle cuando vuelva a hacerlo.' : 'Pasaron más de 24 horas: WhatsApp solo deja enviarle una plantilla. Ábrelo con «Ir al chat», o llama.'}
        </p>
      )}
      {canText && (
        <Reply
          value={text}
          onChange={setText}
          busy={busy === 'send'}
          social={social}
          label={`Respóndele a ${card.name}`}
          onSend={() =>
            run('send', async () => {
              await send(chatUrl(card, 'messages'), card.org, 'POST', { text });
              await taken();
              return { text: `Le respondiste a ${card.name}.` };
            })
          }
        />
      )}
      {note}
      <div className="flex flex-wrap gap-2">
        {!social && <CallButton phone={c.id} name={c.name} headers={card.org ? { 'x-kx-org': card.org } : {}} orderId={card.orderId || undefined} className={small} />}
        <button
          type="button"
          disabled={Boolean(busy)}
          className={small}
          onClick={() =>
            run('done', async () => {
              await send(chatUrl(card, 'done'), card.org, 'PUT', { done: true });
              await taken();
              return { text: `${card.name}: listo.` };
            })
          }
        >
          {busy === 'done' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} {c.waiting && !c.handoff ? 'No necesita respuesta' : 'Ya está atendido'}
        </button>
      </div>
    </div>
  );
}

function CallActions({ card, onSolved }: Act) {
  const [sure, setSure] = useState(false); // "Canceló" asks once more
  const { busy, run, note } = useAct(onSolved);
  return (
    <div className="space-y-4">
      {card.chatId.length >= 8 ? <BigCall tel={card.chatId} name={card.name} orderId={card.orderId} headers={card.org ? { 'x-kx-org': card.org } : {}} /> : <p className="text-sm text-red-700">Este pedido no tiene un celular válido.</p>}
      <div>
        <p className="text-[13px] font-semibold text-slate-900">Al colgar, ¿cómo te fue?</p>
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
          {(Object.keys(CALL_OUTCOMES) as CallOutcome[]).map((id) => (
            <button
              key={id}
              type="button"
              disabled={Boolean(busy)}
              onClick={() => {
                if (id === 'cancelled' && !sure) return setSure(true);
                run(id, async () => {
                  await send('/api/calls/queue', card.org, 'POST', { orderId: card.orderId, outcome: id });
                  return { text: id === 'confirmed' ? `Pedido de ${card.name} confirmado: ${money(card.money)}.` : `${card.name}: ${CALL_OUTCOMES[id].label.toLowerCase()}.`, confirmed: id === 'confirmed' };
                });
              }}
              className={`min-h-[44px] px-2 rounded-xl text-[13px] font-semibold border disabled:opacity-50 ${
                id === 'confirmed' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : id === 'cancelled' ? 'border-red-200 bg-white text-red-700 hover:bg-red-50' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {busy === id ? '…' : id === 'cancelled' && sure ? '¿Seguro? Toca otra vez' : CALL_OUTCOMES[id].label}
            </button>
          ))}
        </div>
      </div>
      {note}
    </div>
  );
}

function NoveltyActions({ card, onSolved }: Act) {
  const o = card.order!;
  const [panel, setPanel] = useState<'notice' | 'solve' | null>(null);
  const [how, setHow] = useState('');
  const { busy, run, note } = useAct(onSolved);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
        <CallButton phone={card.chatId} name={card.name} headers={card.org ? { 'x-kx-org': card.org } : {}} orderId={o.id} className={small} />
        <button type="button" aria-expanded={panel === 'notice'} onClick={() => setPanel(panel === 'notice' ? null : 'notice')} className={small}>
          <Send className="w-4 h-4" /> Avisarle
        </button>
        <button type="button" aria-expanded={panel === 'solve'} onClick={() => setPanel(panel === 'solve' ? null : 'solve')} className={small}>
          <Check className="w-4 h-4" /> Ya se resolvió
        </button>
      </div>
      {panel === 'notice' && (
        <div data-still>
          <NoveltyBox order={o} startOpen onClose={() => setPanel(null)} onSent={() => onSolved({ text: `Le avisaste a ${card.name}. Si sigue sin entregarse, vuelve mañana.` })} />
        </div>
      )}
      {panel === 'solve' && (
        <form
          className="flex flex-col sm:flex-row gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run('solve', async () => {
              await patchNovelty(o, { action: 'resolve', note: how });
              return { text: `Novedad de ${card.name} resuelta.` };
            });
          }}
        >
          <input autoFocus value={how} onChange={(e) => setHow(e.target.value)} maxLength={200} aria-label="Cómo se resolvió" placeholder="Cómo se resolvió (opcional)" className="flex-1 min-w-0 h-11 rounded-xl border border-slate-300 px-3 text-[16px] sm:text-[14px]" />
          <button type="submit" disabled={Boolean(busy)} className={dark}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} Marcar resuelta
          </button>
        </form>
      )}
      {note}
    </div>
  );
}

function OfficeActions({ card, onSolved }: Act) {
  const o = card.order!;
  const [text, setText] = useState(() => officeMessage(o));
  const { busy, run, note } = useAct(onSolved);
  const told = () => send('/api/shift', card.org, 'PATCH', { orderId: o.id });
  const again = 'Si no lo recoge, vuelve en 2 días.';
  return (
    <div className="space-y-3">
      {card.canText ? (
        <Reply
          value={text}
          onChange={setText}
          busy={busy === 'send'}
          label={`Mensaje para ${card.name}`}
          onSend={() =>
            run('send', async () => {
              await send(chatUrl(card, 'messages'), card.org, 'POST', { text });
              const saved = await told().then(() => true, () => false); // the message is already out: never send it twice
              return saved ? { text: `Le avisaste a ${card.name}. ${again}` } : { text: 'El mensaje salió, pero no quedó anotado: puede volver a aparecer.', ok: false };
            })
          }
        />
      ) : (
        <p className="text-[13px] text-slate-700">No ha escrito en las últimas 24 horas, así que WhatsApp solo deja enviarle una plantilla. Lo más rápido es llamar.</p>
      )}
      {note}
      <div className="flex flex-wrap gap-2">
        <CallButton phone={card.chatId} name={card.name} headers={card.org ? { 'x-kx-org': card.org } : {}} orderId={o.id} className={small} />
        <button
          type="button"
          disabled={Boolean(busy)}
          className={small}
          onClick={() =>
            run('told', async () => {
              await told();
              return { text: `${card.name} ya sabe. ${again}` };
            })
          }
        >
          {busy === 'told' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Ya le avisé
        </button>
      </div>
    </div>
  );
}
