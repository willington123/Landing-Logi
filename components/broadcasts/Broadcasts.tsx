'use client';

// Envíos masivos: the list of sends with their results, "No molestar", and the way into a new send or one of them.
import React, { useEffect, useState } from 'react';
import { BellOff, Loader2, Plus, X } from 'lucide-react';
import type { BroadcastMeta, TemplateOption } from '@/lib/broadcast';
import { prettyPhone } from '@/lib/phone';
import NewBroadcast, { type Start } from './NewBroadcast';
import BroadcastDetail from './BroadcastDetail';
import { Progress, StatePill, call, card, chip, cop, input, percent, plural, primary, secondary, when } from './shared';

type View = { at: 'list' } | { at: 'new'; start?: Start } | { at: 'one'; id: string; notice?: string };

export default function Broadcasts() {
  const [list, setList] = useState<BroadcastMeta[] | null>(null);
  const [templates, setTemplates] = useState<TemplateOption[] | null>(null);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ at: 'list' });
  const [tab, setTab] = useState<'sends' | 'optout'>('sends');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const d = await call<{ broadcasts: BroadcastMeta[]; templates: TemplateOption[]; templatesError: string | null }>('/api/broadcasts');
      setList(d.broadcasts);
      setTemplates(d.templates);
      setTemplatesError(d.templatesError);
      setError(null);
    } catch (e: any) {
      setError(e.message);
      setList((l) => l || []);
      setTemplates((t) => t || []);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const go = (v: View) => {
    setView(v);
    window.scrollTo({ top: 0 });
  };

  if (view.at === 'new')
    return <NewBroadcast templates={templates} templatesError={templatesError} start={view.start} onCancel={() => go({ at: 'list' })} onCreated={(id, notice) => (load(), go({ at: 'one', id, notice }))} />;
  if (view.at === 'one') return <BroadcastDetail key={view.id} id={view.id} notice={view.notice} onBack={() => (load(), go({ at: 'list' }))} onNew={(start) => go({ at: 'new', start })} />;

  return (
    <div className="space-y-4">
      <div className={`${card} flex flex-wrap items-start gap-3`}>
        <div className="flex-1 min-w-[240px]">
          <h2 className="text-lg font-semibold text-slate-900">Envíos masivos</h2>
          <p className="text-sm text-slate-500 mt-1">Escríbeles a muchos clientes con una plantilla aprobada, ahora o a la hora que elijas. Konnexa sigue enviando aunque cierres esta página, y aquí ves quién leyó, respondió y compró.</p>
        </div>
        <button type="button" onClick={() => go({ at: 'new' })} className={primary}>
          <Plus className="w-4 h-4" /> Nuevo envío
        </button>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={() => setTab('sends')} className={chip(tab === 'sends')}>
          Envíos
        </button>
        <button type="button" onClick={() => setTab('optout')} className={chip(tab === 'optout')}>
          <BellOff className="w-3.5 h-3.5" /> No molestar
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {tab === 'optout' ? (
        <OptOutList />
      ) : list === null ? (
        <Loader2 className="w-5 h-5 animate-spin text-slate-300" />
      ) : !list.length ? (
        <div className={`${card} text-sm text-slate-500`}>Todavía no has hecho envíos. Con «Nuevo envío» eliges la plantilla y los clientes; antes de enviar puedes probarlo en tu celular.</div>
      ) : (
        <div className="grid gap-3">
          {list.map((b) => (
            <button key={b.id} type="button" onClick={() => go({ at: 'one', id: b.id })} className={`${card} text-left hover:border-slate-300 transition`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">{b.name}</span>
                <StatePill b={b} />
                <span className="ml-auto text-[12px] text-slate-500">{b.state === 'scheduled' ? `Sale ${when(b.at)}` : when(b.startedAt || b.createdAt)}</span>
              </div>
              <div className="mt-3">
                <Progress b={b} />
              </div>
              <p className="mt-1.5 text-[12.5px] text-slate-600">
                {b.sent.toLocaleString('es-CO')} de {plural(b.total, 'enviado', 'enviados')}
                {b.failed ? ` · ${b.failed} con error` : ''}
                {b.skipped ? ` · ${b.skipped} omitidos` : ''}
              </p>
              {b.stats && b.sent > 0 && (
                <p className="mt-1 text-[12.5px] text-slate-600">
                  Leyeron {percent(b.stats.read, b.sent)} · Respondieron {percent(b.stats.replied, b.sent)} · {plural(b.stats.orders, 'cliente compró', 'clientes compraron')}
                  {b.stats.revenue ? ` (${cop(b.stats.revenue)})` : ''}
                </p>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const WHY: Record<string, string> = { chat: 'Lo pidió en el chat', meta: 'Lo pidió en WhatsApp', manual: 'Agregado por el equipo' };

function OptOutList() {
  const [items, setItems] = useState<{ phone: string; at: string; why: string; name?: string | null }[] | null>(null);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    call('/api/broadcasts/optout').then(
      (d) => setItems(d.items),
      (e) => (setError(e.message), setItems([])),
    );
  }, []);
  const save = async (p: string, remove = false) => {
    setError(null);
    try {
      setItems((await call('/api/broadcasts/optout', { phone: p, remove })).items);
      if (!remove) setPhone('');
    } catch (e: any) {
      setError(e.message);
    }
  };
  return (
    <div className={`${card} space-y-4`}>
      <p className="text-sm text-slate-600">
        Estos clientes no reciben envíos masivos; los avisos de sus pedidos sí les llegan. Konnexa agrega solo a quien escribe un mensaje como <b>SALIR</b>, <b>STOP</b> o <b>«no me escriban más»</b>. Puedes contarlo en tu
        plantilla: «Escribe SALIR si no quieres más promociones».
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (phone.trim()) save(phone);
        }}
      >
        <label className="text-sm text-slate-700 flex-1 min-w-[180px]">
          Celular
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="300 123 4567" className={input} />
        </label>
        <button type="submit" disabled={!phone.trim()} className={secondary}>
          Agregar
        </button>
      </form>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {items === null ? (
        <Loader2 className="w-5 h-5 animate-spin text-slate-300" />
      ) : !items.length ? (
        <p className="text-sm text-slate-500">Nadie ha pedido salir.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {items.map((x) => (
            <div key={x.phone} className="py-2.5 flex items-center gap-3 text-[13px]">
              <div className="flex-1 min-w-0">
                <p className="font-medium text-slate-900 truncate">{x.name || prettyPhone(x.phone)}</p>
                <p className="text-slate-500">
                  {x.name ? `${prettyPhone(x.phone)} · ` : ''}
                  {WHY[x.why] || ''} · {when(x.at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => confirm('¿Quitarlo de la lista? Volverá a recibir envíos masivos. Hazlo solo si el cliente te lo pidió.') && save(x.phone, true)}
                aria-label={`Quitar ${x.name || x.phone}`}
                className="h-9 px-2 text-slate-500 hover:text-red-600 inline-flex items-center gap-1"
              >
                <X className="w-4 h-4" /> Quitar
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
