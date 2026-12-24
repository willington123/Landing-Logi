'use client';

// Novedades: every order the carrier couldn't deliver, the oldest first, to call or write to the customer before
// the package goes back. It leaves the list when the carrier moves it or someone marks it as solved.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Skeleton } from '@/components/layout/Loading';
import Link from 'next/link';
import { CheckCircle2, ExternalLink, Loader2, MessageCircle, PackageCheck, RefreshCw, Search, Send } from 'lucide-react';
import CallButton from '@/components/calls/CallButton';
import StorePicker, { useInboxStores } from '@/components/crm/StorePicker';
import NoveltyBox, { patchNovelty } from '@/components/orders/NoveltyBox';
import { isCloud } from '@/lib/cloud';
import { plainText } from '@/lib/global-search';
import { orderOrgHeaders, storeColor } from '@/lib/inbox-stores';
import { daysOpen, LATE_DAYS, RESOLVED_DAYS, type NoveltyItem } from '@/lib/novelty';
import { orderStatusName } from '@/lib/order-status';
import { normalizePhone } from '@/lib/phone';

const money = (v: number) => `$${Math.round(v || 0).toLocaleString('es-CO')}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
const ageLabel = (d: number) => (d <= 0 ? 'Desde hoy' : d === 1 ? 'Hace 1 día' : `Hace ${d} días`);
const button = 'h-10 px-3 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 disabled:opacity-50';
const keyOf = (x: NoveltyItem) => `${x.order._org || ''}:${x.order.id}`;

type Tab = 'open' | 'untold' | 'resolved';

export default function NoveltiesList() {
  const { stores, chosen, sel } = useInboxStores();
  const [cloud, setCloud] = useState<boolean | null>(null);
  const [open, setOpen] = useState<NoveltyItem[] | null>(null);
  const [resolved, setResolved] = useState<NoveltyItem[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>('open');
  const [q, setQ] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    isCloud().then(setCloud);
  }, []);

  const load = useCallback(async () => {
    if (!cloud || !chosen) return;
    const mine = ++seq.current;
    setLoading(true);
    const several = chosen.length > 1;
    const targets = chosen.length || stores?.length ? chosen : [null]; // no list of stores: the session's one
    const parts = await Promise.all(
      targets.map(async (s) => {
        try {
          const res = await fetch('/api/novelties', { cache: 'no-store', headers: s && !s.current ? { 'x-kx-org': s.id } : {} });
          const d = await res.json().catch(() => ({}));
          if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
          const mark = (x: NoveltyItem): NoveltyItem => ({ ...x, order: { ...x.order, ...(s && !s.current ? { _org: s.id } : {}), ...(several && s ? { _store: s.name } : {}) } });
          return { open: (d.open as NoveltyItem[]).map(mark), resolved: (d.resolved as NoveltyItem[]).map(mark), error: '' };
        } catch (e: any) {
          return { open: [], resolved: [], error: `${s ? `${s.name}: ` : ''}${e.message}` };
        }
      }),
    );
    if (mine !== seq.current) return;
    setOpen(parts.flatMap((p) => p.open).sort((a, b) => a.open!.since.localeCompare(b.open!.since)));
    setResolved(parts.flatMap((p) => p.resolved).sort((a, b) => b.order.noveltyResolved!.at.localeCompare(a.order.noveltyResolved!.at)));
    setFailed(parts.map((p) => p.error).filter(Boolean));
    setLoading(false);
  }, [cloud, chosen, stores]);

  useEffect(() => {
    load();
  }, [load]);

  const untold = useMemo(() => (open || []).filter((x) => !x.order.novelty?.sent), [open]);
  const shown = useMemo(() => {
    const list = tab === 'open' ? open || [] : tab === 'untold' ? untold : resolved;
    const words = plainText(q).split(' ').filter(Boolean);
    if (!words.length) return list;
    return list.filter(({ order: o, open: n }) => {
      const hay = plainText([o.orderNumber, o.customerName, o.phone, (o.phone || '').replace(/\D/g, ''), o.city, o.trackingNumber, o.carrier, n?.text].filter(Boolean).join(' '));
      return words.every((w) => hay.includes(w));
    });
  }, [tab, open, untold, resolved, q]);

  if (cloud === false) return <p className="text-sm text-slate-500">Las novedades necesitan la base de datos conectada.</p>;
  const first = !open;
  const late = (open || []).filter((x) => daysOpen(x.open!.since) >= LATE_DAYS).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-slate-900">Pedidos con problema de entrega</h1>
          {!first && open.length > 0 && (
            <p className="text-sm text-slate-500 mt-1">
              {money(open.reduce((n, x) => n + (x.order.totalAmount || 0), 0))} en espera
              {late > 0 && (
                <>
                  {' · '}
                  <span className="font-semibold text-red-700">
                    {late} {late === 1 ? 'lleva' : 'llevan'} {LATE_DAYS} días o más
                  </span>
                </>
              )}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 max-w-full">
          {stores && <StorePicker stores={stores} sel={sel} />}
          <button type="button" onClick={load} disabled={loading} aria-label="Actualizar" className={`${button} w-10 px-0`}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div role="tablist" className="flex gap-1 overflow-x-auto">
          {(
            [
              ['open', 'Por resolver', open?.length],
              ['untold', 'Sin avisar', open ? untold.length : undefined],
              ['resolved', 'Resueltas', open ? resolved.length : undefined],
            ] as [Tab, string, number | undefined][]
          ).map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`h-10 px-3 rounded-xl text-[13px] font-semibold whitespace-nowrap ${tab === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {label}
              {n !== undefined && <span className="ml-1.5 tabular-nums opacity-70">{n}</span>}
            </button>
          ))}
        </div>
        <label className="relative block sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} type="search" aria-label="Buscar novedad" placeholder="Pedido, cliente, guía…" className="w-full h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm" />
        </label>
      </div>

      {failed.map((f) => (
        <p key={f} role="alert" className="text-sm text-red-600">
          No se pudieron cargar las novedades. {f}
        </p>
      ))}

      {first ? (
        <Skeleton />
      ) : shown.length ? (
        <ul className="space-y-3">
          {shown.map((x) => (
            <Card key={keyOf(x)} item={x} onChanged={load} />
          ))}
        </ul>
      ) : (
        !failed.length && (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
            <PackageCheck className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="mt-3 text-sm font-semibold text-slate-900">
              {q.trim() ? 'Ninguna novedad coincide con la búsqueda.' : tab === 'open' ? 'No hay novedades por resolver.' : tab === 'untold' ? 'No hay clientes por avisar.' : `No se ha resuelto ninguna en los últimos ${RESOLVED_DAYS} días.`}
            </p>
          </div>
        )
      )}

      {!first && (
        <p className="text-[13px] text-slate-500">
          Las novedades llegan solas si la transportadora le informa a Konnexa. Si no, abre el pedido en{' '}
          <Link href="/orders" className="font-semibold text-brand-blue hover:underline">
            Pedidos
          </Link>{' '}
          y anótala en «Novedad de envío».
        </p>
      )}
    </div>
  );
}

function Card({ item, onChanged }: { item: NoveltyItem; onChanged: () => Promise<void> }) {
  const { order: o, open: n } = item;
  const [panel, setPanel] = useState<'notice' | 'solve' | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chat = (o.whatsapp?.to || o.whatsappFrom || normalizePhone(o.phone || '')).replace(/\D/g, '');
  const org = o._org ? `&org=${encodeURIComponent(o._org)}` : '';
  const days = n ? daysOpen(n.since) : 0;
  const done = o.noveltyResolved;

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      await patchNovelty(o, body);
      await onChanged();
      setPanel(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-slate-900 break-words">{o.customerName || 'Cliente'}</p>
          <p className="text-[13px] text-slate-500 break-words">
            <Link href={`/orders?pedido=${encodeURIComponent(o.id)}${org}`} className="font-semibold text-brand-blue hover:underline">
              {o.orderNumber || 'Ver pedido'}
            </Link>
            {[o.city, money(o.totalAmount)].filter(Boolean).map((t) => ` · ${t}`)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          {n && <span className={`text-[12px] font-semibold px-2 py-1 rounded-lg whitespace-nowrap ${days >= LATE_DAYS ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>{ageLabel(days)}</span>}
          {!n && <span className="text-[12px] font-semibold px-2 py-1 rounded-lg bg-slate-100 text-slate-700">{orderStatusName(o.status)}</span>}
          {o._store && <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded max-w-[9rem] truncate ${storeColor(o._org || 'current')}`}>{o._store}</span>}
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-sm text-slate-900 break-words first-letter:uppercase">{n?.text || o.novelty?.fields?.novelty || o.novelty?.text}</p>
        <p className="text-[13px] text-slate-500 break-words">
          {o.carrier || 'Transportadora sin anotar'}
          {o.trackingNumber && (
            <>
              {' · Guía '}
              {/^https:\/\//.test(o.trackingUrl || '') ? (
                <a href={o.trackingUrl!} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-blue hover:underline inline-flex items-center gap-1">
                  {o.trackingNumber} <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                o.trackingNumber
              )}
            </>
          )}
        </p>
        {n && (
          <p className="text-[13px]">
            {o.novelty?.sent ? (
              <span className="text-emerald-700">Cliente avisado el {day(o.novelty.at)}{o.novelty.by ? ` por ${o.novelty.by}` : ''}</span>
            ) : o.novelty?.error ? (
              <span className="text-red-600">El aviso no salió: {o.novelty.error}</span>
            ) : (
              <span className="text-slate-500">El equipo aún no le ha avisado al cliente</span>
            )}
          </p>
        )}
        {!n && done && (
          <p className="text-[13px] text-emerald-700 break-words">
            Resuelta el {day(done.at)}{done.by ? ` por ${done.by}` : ''}{done.note ? `: ${done.note}` : ''}
          </p>
        )}
      </div>

      {n ? (
        <>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
            <CallButton phone={chat} name={o.customerName} headers={orderOrgHeaders(o)} orderId={o.id} className={button} />
            {chat.length >= 8 && (
              <Link href={`/crm?c=${encodeURIComponent(chat)}${org}`} className={button}>
                <MessageCircle className="w-4 h-4" /> Ir al chat
              </Link>
            )}
            <button type="button" aria-expanded={panel === 'notice'} onClick={() => setPanel(panel === 'notice' ? null : 'notice')} className={button}>
              <Send className="w-4 h-4" /> Avisar
            </button>
            <button type="button" aria-expanded={panel === 'solve'} onClick={() => setPanel(panel === 'solve' ? null : 'solve')} className={button}>
              <CheckCircle2 className="w-4 h-4" /> Resuelta
            </button>
          </div>
          {panel === 'notice' && <NoveltyBox order={o} startOpen onClose={() => setPanel(null)} onChanged={onChanged} />}
          {panel === 'solve' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act({ action: 'resolve', note });
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} aria-label="Cómo se resolvió" placeholder="Cómo se resolvió (opcional)" className="flex-1 min-w-0 h-10 rounded-xl border border-slate-200 px-3 text-sm" />
              <button type="submit" disabled={busy} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Marcar resuelta
              </button>
            </form>
          )}
        </>
      ) : (
        ['shipped', 'admitted', 'confirmed_by_voice'].includes(o.status) && (
          <button type="button" disabled={busy} onClick={() => act({ action: 'reopen' })} className={button}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} Volver a abrir
          </button>
        )
      )}
      {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
    </li>
  );
}
