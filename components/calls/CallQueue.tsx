'use client';

// Llamadas: the orders to confirm, one after another, called from the team member's own phone and SIM. On the phone
// "Llamar" opens the dialer; on the computer it sends the number to the phone. After each call: how it went, and next.
// It also opens the number the computer sent (the part of the address after "#").
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Skeleton } from '@/components/layout/Loading';
import Link from 'next/link';
import { CheckCircle2, Loader2, MapPin, MessageCircle, Package, Phone, RefreshCw, SkipForward, X } from 'lucide-react';
import { callVia, noteCall, onPhone, OUTCOMES, sendToPhone, type PhoneResult } from '@/components/calls/CallButton';
import PhoneSetup from '@/components/calls/PhoneSetup';
import StorePicker, { useInboxStores } from '@/components/crm/StorePicker';
import { CALL_OUTCOMES, QUEUE_DAYS, queueTab, readCallLink, sortQueue, type CallOutcome, type PhoneCallLink, type QueueTab } from '@/lib/call-queue';
import { isCloud } from '@/lib/cloud';
import { orderOrgHeaders, storeColor } from '@/lib/inbox-stores';
import { normalizePhone, prettyPhone } from '@/lib/phone';
import type { OrderItem } from '@/lib/types';

const money = (v: number) => `$${Math.round(v || 0).toLocaleString('es-CO')}`;
const time = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
const ago = (iso: string, now: number) => {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.floor(m / 60)} h` : `hace ${Math.floor(m / 1440)} ${m < 2880 ? 'día' : 'días'}`;
};
const keyOf = (o: OrderItem) => `${o._org || ''}:${o.id}`;
// The order on screen stays there when new ones come in; once a call is noted (here or on the phone) it moves on.
const pinOf = (o: OrderItem) => `${keyOf(o)}|${o.teamCalls?.[0]?.at || ''}`;
const telOf = (o: OrderItem) => normalizePhone(o.phone || '');
const chatOf = (o: OrderItem) => (o.whatsapp?.to || o.whatsappFrom || telOf(o)).replace(/\D/g, '');
const card = 'bg-white rounded-2xl border border-slate-200/80';
const small = 'h-10 px-3 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 disabled:opacity-50';

// Big "Llamar": the dialer on a phone; on a computer, the person's phone (or the one linked to the computer).
// `auto`: each new value starts a countdown and calls (the next order, right after noting the last one).
export function BigCall({ tel, name, orderId, headers, auto = 0 }: { tel: string; name?: string; orderId?: string; headers?: Record<string, string>; auto?: number }) {
  const [via, setVia] = useState<'' | 'pc' | 'sending' | PhoneResult['via']>('');
  const [error, setError] = useState('');
  const [left, setLeft] = useState(0);
  const shown = useRef(''); // an answer about the previous number isn't shown on the next one
  const started = useRef(auto);
  useEffect(() => {
    shown.current = `${tel}|${orderId || ''}`;
    setVia('');
    setLeft(0);
  }, [tel, orderId]);
  useEffect(() => {
    if (auto === started.current) return;
    started.current = auto;
    setLeft(5);
  }, [auto]);

  const call = async () => {
    const mine = shown.current;
    setLeft(0);
    setVia('sending');
    const r = await sendToPhone({ to: tel, name, orderId }, headers);
    if (shown.current !== mine) return;
    setVia(r.via);
    setError(r.error || '');
    if (r.via === 'none' || r.via === 'failed') window.location.href = `tel:+${tel}`;
  };
  const latest = useRef(call);
  latest.current = call;
  useEffect(() => {
    if (!left) return;
    const t = setTimeout(() => (left === 1 ? latest.current() : setLeft(left - 1)), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <div>
      <a
        href={`tel:+${tel}`}
        onClick={(e) => {
          if (onPhone()) return;
          if (callVia() === 'pc') return setVia('pc');
          e.preventDefault();
          if (via !== 'sending') call();
        }}
        className="h-14 w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-[17px] font-bold inline-flex items-center justify-center gap-2"
      >
        {via === 'sending' ? <Loader2 className="w-5 h-5 animate-spin" /> : <Phone className="w-5 h-5" />} Llamar a {prettyPhone(tel)}
      </a>
      {left > 0 && (
        <p role="status" className="mt-2 text-[13px] text-slate-600">
          Llamando en {left}…{' '}
          <button type="button" onClick={() => setLeft(0)} className="font-semibold text-brand-blue hover:underline">
            Detener
          </button>
        </p>
      )}
      {via === 'sending' && (
        <p role="status" className="mt-2 text-[13px] text-slate-600">
          Enviando a tu celular…
        </p>
      )}
      {via === 'dialing' && (
        <p role="status" className="mt-2 text-[13px] font-semibold text-emerald-700">
          Tu celular está marcando.
        </p>
      )}
      {via === 'pc' && (
        <p role="status" className="mt-2 text-[13px] text-slate-600">
          Se abre Enlace Móvil con el número. Si no se abrió, revisa los pasos de arriba.
        </p>
      )}
      {via && via !== 'pc' && via !== 'sending' && via !== 'dialing' && (
        <p role="status" className="mt-2 text-[13px] text-slate-600">
          {via === 'no' ? `${error || 'Tu celular no pudo marcar.'} ` : via === 'sent' ? 'Ya está en tu celular: toca el aviso y luego «Llamar». ' : via === 'none' ? 'Todavía no tienes un celular conectado. ' : 'No se pudo enviar a tu celular. '}
          <a href={`tel:+${tel}`} className="font-semibold text-brand-blue hover:underline">
            Llamar con la app de este computador
          </a>
        </p>
      )}
    </div>
  );
}

export default function CallQueue() {
  const { stores, chosen, sel } = useInboxStores();
  const [cloud, setCloud] = useState<boolean | null>(null);
  const [orders, setOrders] = useState<OrderItem[] | null>(null);
  const [today, setToday] = useState({ calls: 0, confirmed: 0 });
  const [failed, setFailed] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<QueueTab>('now');
  const [picked, setPicked] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [saving, setSaving] = useState<CallOutcome | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sure, setSure] = useState(false); // "Canceló" asks once more
  const [link, setLink] = useState<PhoneCallLink | null>(null);
  const [ready, setReady] = useState(false); // the app that dials by itself is connected
  const [follow, setFollow] = useState(false); // after noting a call, dial the next one
  const [auto, setAuto] = useState(0);
  useEffect(() => setFollow(localStorage.getItem('kx_call_follow') === '1'), []);
  const seq = useRef(0);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    isCloud().then(setCloud);
    const read = () => {
      const l = readCallLink(window.location.hash);
      if (l) setLink(l);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const load = useCallback(async () => {
    if (!cloud || !chosen) return;
    const mine = ++seq.current;
    setLoading(true);
    const several = chosen.length > 1;
    const targets = chosen.length || stores?.length ? chosen : [null]; // no list of stores: the session's one
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const parts = await Promise.all(
      targets.map(async (s) => {
        try {
          const res = await fetch(`/api/calls/queue?since=${start.toISOString()}`, { cache: 'no-store', headers: s && !s.current ? { 'x-kx-org': s.id } : {} });
          const d = await res.json().catch(() => ({}));
          if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
          return { orders: (d.orders as OrderItem[]).map((o) => ({ ...o, ...(s && !s.current ? { _org: s.id } : {}), ...(several && s ? { _store: s.name } : {}) })), today: d.today, error: '' };
        } catch (e: any) {
          return { orders: [] as OrderItem[], today: { calls: 0, confirmed: 0 }, error: `${s ? `${s.name}: ` : ''}${e.message}` };
        }
      }),
    );
    if (mine !== seq.current) return;
    setLoading(false);
    setFailed(parts.map((p) => p.error).filter(Boolean));
    if (parts.length && parts.every((p) => p.error)) return; // keep what was on screen
    setNow(Date.now());
    setOrders(parts.flatMap((p) => p.orders));
    setToday(parts.reduce((t, p) => ({ calls: t.calls + p.today.calls, confirmed: t.confirmed + p.today.confirmed }), { calls: 0, confirmed: 0 }));
  }, [cloud, chosen, stores]);

  // Kept up to date: what is noted on the phone leaves the list on the computer.
  useEffect(() => {
    load();
    const again = () => document.visibilityState === 'visible' && load();
    const t = setInterval(again, 30000);
    document.addEventListener('visibilitychange', again);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', again);
    };
  }, [load]);

  const lists = useMemo(() => {
    const out: Record<QueueTab, OrderItem[]> = { now: [], later: [], wrong: [] };
    for (const o of sortQueue(orders || [], now)) out[queueTab(o, now)].push(o);
    // The skipped ones go to the end, in the order they were skipped.
    out.now.sort((a, b) => skipped.indexOf(keyOf(a)) - skipped.indexOf(keyOf(b)));
    return out;
  }, [orders, now, skipped]);

  // The number sent from the computer: if its order is on the list, it opens there.
  const linked = link?.order ? (orders || []).find((o) => o.id === link.order) : undefined;
  const linkedKey = linked ? pinOf(linked) : '';
  const closeLink = useCallback(() => {
    setLink(null);
    window.history.replaceState(null, '', window.location.pathname);
  }, []);
  useEffect(() => {
    if (!linkedKey) return;
    setPicked(linkedKey);
    closeLink();
  }, [linkedKey, closeLink]);

  const list = lists[tab];
  const active = (orders || []).find((o) => pinOf(o) === picked) || (tab === 'now' ? list[0] : undefined);
  const activeKey = active ? keyOf(active) : '';
  const activePin = active ? pinOf(active) : '';
  useEffect(() => setSure(false), [activePin]);
  useEffect(() => {
    // Not over a choice just made (the number sent from the computer).
    if (activePin) setPicked((cur) => (cur && (orders || []).some((o) => pinOf(o) === cur) ? cur : activePin));
  }, [activePin, orders]);
  const rest = list.filter((o) => keyOf(o) !== activeKey);

  const result = async (o: OrderItem, outcome: CallOutcome) => {
    if (outcome === 'cancelled' && !sure) return setSure(true);
    setSaving(outcome);
    setMsg(null);
    let saved = false;
    try {
      const res = await fetch('/api/calls/queue', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', ...orderOrgHeaders(o) }, body: JSON.stringify({ orderId: o.id, outcome }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      setMsg({ ok: true, text: `${o.customerName || o.orderNumber}: ${CALL_OUTCOMES[outcome].label.toLowerCase()}. Sigue el próximo.` });
      saved = true;
      top.current?.scrollIntoView({ block: 'start' });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      await load(); // the next one comes up
      setSaving(null);
      if (saved && ready && follow && tab === 'now') setAuto((n) => n + 1);
    }
  };

  if (cloud === false) return <p className="text-sm text-slate-500">Las llamadas necesitan la base de datos conectada.</p>;

  return (
    <div className="space-y-4">
      <div ref={top} className="flex flex-wrap items-start justify-between gap-3 scroll-mt-20">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-slate-900">Pedidos por confirmar</h1>
          <p className="text-sm text-slate-500 mt-1">
            Hoy: {today.calls} {today.calls === 1 ? 'llamada' : 'llamadas'} · {today.confirmed} {today.confirmed === 1 ? 'confirmado' : 'confirmados'}
          </p>
        </div>
        <div className="flex items-center gap-2 max-w-full">
          {stores && <StorePicker stores={stores} sel={sel} />}
          <button type="button" onClick={load} disabled={loading} aria-label="Actualizar" className={`${small} w-10 px-0`}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {link && !linked && (orders || !link.order) && <LinkedCall link={link} onClose={closeLink} />}
      <PhoneSetup onReady={setReady} />

      {msg && (
        <p role="status" className={`text-[13px] font-semibold ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>
          {msg.text}
        </p>
      )}
      {failed.map((f) => (
        <p key={f} role="alert" className="text-sm text-red-600">
          No se pudieron cargar los pedidos. {f}
        </p>
      ))}

      <div role="tablist" className="flex gap-1 overflow-x-auto">
        {(
          [
            ['now', 'Por llamar'],
            ['later', 'Más tarde'],
            ['wrong', 'Número equivocado'],
          ] as [QueueTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
              setPicked(null);
            }}
            className={`h-10 px-3 rounded-xl text-[13px] font-semibold whitespace-nowrap ${tab === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {label}
            {orders && <span className="ml-1.5 tabular-nums opacity-70">{lists[id].length}</span>}
          </button>
        ))}
      </div>

      {!orders && !failed.length && <Skeleton shape="form" />}

      {active && (
        <section aria-label="Pedido para llamar" className={`${card} p-4 sm:p-6 space-y-4`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-lg font-bold text-slate-900 break-words">{active.customerName || 'Cliente'}</p>
              <p className="text-[13px] text-slate-500">
                <Link href={`/orders?pedido=${encodeURIComponent(active.id)}${active._org ? `&org=${encodeURIComponent(active._org)}` : ''}`} className="font-semibold text-brand-blue hover:underline">
                  {active.orderNumber}
                </Link>{' '}
                · {ago(active.createdAt, now)}
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-lg font-bold text-slate-900 tabular-nums">{money(active.totalAmount)}</p>
              {active._store && <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded inline-block max-w-[9rem] truncate ${storeColor(active._org || 'current')}`}>{active._store}</span>}
            </div>
          </div>
          <div className="space-y-1.5 text-sm text-slate-700">
            <p className="flex gap-2 break-words">
              <Package className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span className="min-w-0">
                {[active.productName, active.comboName, /unidad/i.test(active.comboName || '') ? '' : `${active.units} ${active.units === 1 ? 'unidad' : 'unidades'}`].filter(Boolean).join(' · ')}
              </span>
            </p>
            <p className="flex gap-2 break-words">
              <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span className="min-w-0">{[active.address, active.city, active.department].filter(Boolean).join(', ') || 'Sin dirección: pídesela'}</span>
            </p>
            {active.notes && <p className="text-[13px] text-slate-500 break-words">Nota: {active.notes}</p>}
            {active.teamCalls?.[0] && (
              <p className="text-[13px] text-amber-700">
                {active.teamCalls.length} {active.teamCalls.length === 1 ? 'llamada' : 'llamadas'}. Última: {CALL_OUTCOMES[active.teamCalls[0].outcome]?.label.toLowerCase()}, {active.teamCalls[0].by}, {ago(active.teamCalls[0].at, now)}.
              </p>
            )}
          </div>

          {telOf(active).length >= 8 ? (
            <BigCall tel={telOf(active)} name={active.customerName} orderId={active.id} headers={orderOrgHeaders(active)} auto={auto} />
          ) : (
            <p className="text-sm text-red-600">Este pedido no tiene un celular válido.</p>
          )}

          <div>
            <p className="text-[13px] font-semibold text-slate-900">Al colgar, ¿cómo te fue?</p>
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(Object.keys(CALL_OUTCOMES) as CallOutcome[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={saving !== null}
                  onClick={() => result(active, id)}
                  className={`min-h-[44px] px-2 rounded-xl text-[13px] font-semibold border disabled:opacity-50 ${
                    id === 'confirmed' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : id === 'cancelled' ? 'border-red-200 bg-white text-red-700 hover:bg-red-50' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {saving === id ? '…' : id === 'cancelled' && sure ? '¿Seguro? Toca otra vez' : CALL_OUTCOMES[id].label}
                </button>
              ))}
            </div>
          </div>

          {ready && (
            <label className="flex items-center gap-2 text-[13px] text-slate-700">
              <input
                type="checkbox"
                checked={follow}
                onChange={(e) => {
                  setFollow(e.target.checked);
                  localStorage.setItem('kx_call_follow', e.target.checked ? '1' : '0');
                }}
                className="w-4 h-4"
              />
              Al anotar el resultado, marcar el siguiente solo
            </label>
          )}

          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            {chatOf(active).length >= 8 && (
              <Link href={`/crm?c=${encodeURIComponent(chatOf(active))}${active._org ? `&org=${encodeURIComponent(active._org)}` : ''}`} className={small}>
                <MessageCircle className="w-4 h-4" /> Ir al chat
              </Link>
            )}
            {tab === 'now' && rest.length > 0 && (
              <button
                type="button"
                className={small}
                onClick={() => {
                  setSkipped((s) => [...s.filter((k) => k !== activeKey), activeKey]);
                  setPicked(null);
                  setMsg(null);
                }}
              >
                <SkipForward className="w-4 h-4" /> Saltar por ahora
              </button>
            )}
          </div>
        </section>
      )}

      {rest.length > 0 && (
        <section className={`${card} overflow-hidden`}>
          {active && <h2 className="px-4 pt-3 text-[13px] font-semibold text-slate-900">Siguen</h2>}
          <ul className="divide-y divide-slate-100">
            {rest.slice(0, 50).map((o) => (
              <li key={keyOf(o)}>
                <button
                  type="button"
                  onClick={() => {
                    setPicked(pinOf(o));
                    top.current?.scrollIntoView({ block: 'start' });
                  }}
                  className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900 truncate">{o.customerName || 'Cliente'}</span>
                    <span className="block text-[12.5px] text-slate-500 truncate">
                      {[o.orderNumber, o.productName, o.city].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="text-right text-[12.5px] text-slate-500 shrink-0">
                    <span className="block font-semibold text-slate-900 tabular-nums">{money(o.totalAmount)}</span>
                    {tab === 'later' && o.callAgainAt ? `desde ${time(o.callAgainAt)}` : ago(o.createdAt, now)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {rest.length > 50 && <p className="px-4 py-3 text-[12.5px] text-slate-500">Y {rest.length - 50} más.</p>}
        </section>
      )}

      {orders && !list.length && !active && !failed.length && (
        <div className={`${card} p-8 text-center`}>
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
          <p className="mt-3 text-sm font-semibold text-slate-900">{tab === 'now' ? 'No hay pedidos por llamar ahora.' : tab === 'later' ? 'No hay llamadas para más tarde.' : 'No hay números equivocados.'}</p>
        </div>
      )}
      <p className="text-[13px] text-slate-500">Aquí están los pedidos sin confirmar de los últimos {QUEUE_DAYS} días. «No contestó» vuelve a la lista en 2 horas, «Ocupado» en 1 y «Llamar después» en 3.</p>
    </div>
  );
}

// A number sent from the computer that isn't on the list (a chat, a delivery problem, an order already confirmed).
function LinkedCall({ link, onClose }: { link: PhoneCallLink; onClose: () => void }) {
  const [state, setState] = useState('');
  const headers: Record<string, string> = link.org ? { 'x-kx-org': link.org } : {};
  return (
    <section aria-label="Número enviado desde el computador" className="rounded-2xl border-2 border-emerald-500 bg-white p-4 sm:p-6 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-lg font-bold text-slate-900 break-words min-w-0">{link.name || prettyPhone(link.tel)}</p>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-slate-400 hover:text-slate-700">
          <X className="w-5 h-5" />
        </button>
      </div>
      <BigCall tel={link.tel} name={link.name} headers={headers} />
      <p className="text-[13px] font-semibold text-slate-900">Al colgar, ¿cómo te fue? Queda en las notas del chat.</p>
      <div className="grid grid-cols-2 gap-2">
        {OUTCOMES.map((o) => (
          <button
            key={o.id}
            type="button"
            disabled={state === 'saving'}
            onClick={async () => {
              setState('saving');
              try {
                await noteCall(link.tel, o.id, headers);
                onClose();
              } catch (e: any) {
                setState(e.message);
              }
            }}
            className="min-h-[44px] rounded-xl border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {o.label}
          </button>
        ))}
      </div>
      {state && state !== 'saving' && <p className="text-[13px] text-red-600">{state}</p>}
    </section>
  );
}
