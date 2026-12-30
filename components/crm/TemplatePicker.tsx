'use client';

// Pick any approved WhatsApp template and send it to one chat, at any time (outside the 24 h window it's the only
// way to write). `icon`: the small button of the message bar.
import React, { useEffect, useState } from 'react';
import { FileText, Loader2, Search, Send, X } from 'lucide-react';
import { crmApi } from '@/components/crm/CrmParts';
import { fillBody } from '@/lib/broadcast';

interface Tpl {
  name: string;
  lang: string;
  category: string;
  body: string;
  vars: number;
  buttons: string[];
  values: string[];
  ok: boolean;
  why?: string;
}

const CATEGORY: Record<string, string> = { MARKETING: 'Marketing', UTILITY: 'Utilidad', AUTHENTICATION: 'Autenticación' };
const pretty = (name: string) => name.replace(/_/g, ' ');
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function TemplatePicker({ chatId, headers, onSent, icon }: { chatId: string; headers?: HeadersInit; onSent: () => void; icon?: boolean }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Tpl[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<Tpl | null>(null);
  const [vals, setVals] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    setList(null);
    setError(null);
    setPick(null);
    setQuery('');
    crmApi<{ templates: Tpl[] }>(`/api/whatsapp/conversations/${encodeURIComponent(chatId)}/template`, { headers })
      .then((d) => setList(d.templates.sort((a, b) => Number(b.ok) - Number(a.ok) || a.name.localeCompare(b.name))))
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chatId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const choose = (t: Tpl) => {
    setPick(t);
    setVals(Array.from({ length: t.vars }, (_, i) => t.values[i] || ''));
    setError(null);
  };

  const send = async () => {
    if (!pick) return;
    setBusy(true);
    setError(null);
    try {
      await crmApi(`/api/whatsapp/conversations/${encodeURIComponent(chatId)}/template`, { method: 'POST', headers, body: JSON.stringify({ name: pick.name, lang: pick.lang, vars: vals }) });
      setOpen(false);
      onSent();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const words = plain(query).split(/\s+/).filter(Boolean);
  const shown = list?.filter((t) => words.every((w) => plain(`${pretty(t.name)} ${t.body}`).includes(w)));
  const missing = pick ? vals.some((v) => !v.trim()) : true;

  return (
    <>
      {icon ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-10 w-10 shrink-0 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-50 flex items-center justify-center"
          aria-label="Enviar una plantilla"
          title="Enviar una plantilla de WhatsApp"
        >
          <FileText className="w-4 h-4" />
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5" /> Elegir plantilla
        </button>
      )}
      {open && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setOpen(false)}>
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{pick ? pretty(pick.name) : 'Enviar una plantilla'}</h3>
                <p className="text-[11px] text-slate-500">{pick ? 'Revisa los datos antes de enviar.' : 'Plantillas aprobadas por WhatsApp.'}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Cerrar">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4 space-y-2 text-sm">
              {!pick && !list && !error && (
                <p className="text-slate-500 text-xs inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Cargando plantillas…
                </p>
              )}
              {!pick && list && list.length === 0 && <p className="text-xs text-slate-500">No tienes plantillas aprobadas. Créalas en Integraciones → WhatsApp → Plantillas.</p>}
              {!pick && list && list.length > 5 && (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar plantilla"
                    aria-label="Buscar plantilla"
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-[16px] sm:text-sm outline-none focus:border-slate-900"
                  />
                </div>
              )}
              {!pick && list && list.length > 0 && !shown?.length && <p className="text-xs text-slate-500">Ninguna plantilla dice eso.</p>}
              {!pick &&
                shown?.map((t) => (
                  <button
                    key={`${t.name}-${t.lang}`}
                    type="button"
                    disabled={!t.ok}
                    onClick={() => choose(t)}
                    className="w-full text-left rounded-xl border border-slate-200 px-3 py-2.5 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50 disabled:hover:bg-white disabled:hover:border-slate-200"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 text-[13px]">{pretty(t.name)}</span>
                      <span className="text-[10px] px-1.5 py-px rounded-full bg-slate-100 text-slate-600">{CATEGORY[t.category] || t.category}</span>
                      <span className="text-[10px] text-slate-400">{t.lang}</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2 whitespace-pre-line">{t.body}</p>
                    {!t.ok && t.why && <p className="text-[11px] text-amber-700 mt-1">{t.why}</p>}
                  </button>
                ))}

              {pick && (
                <>
                  {pick.vars > 0 && (
                    <div className="space-y-2">
                      {vals.map((v, i) => (
                        <label key={i} className="block">
                          <span className="block text-[11px] font-semibold text-slate-600 mb-0.5">Dato {`{{${i + 1}}}`}</span>
                          <input
                            className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm outline-none focus:border-slate-900"
                            value={v}
                            maxLength={300}
                            onChange={(e) => setVals((cur) => cur.map((x, k) => (k === i ? e.target.value : x)))}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                  <div className="rounded-xl bg-[#e7fbe9] border border-emerald-100 px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 mb-1">Así le llega</p>
                    <p className="text-[13px] text-slate-800 whitespace-pre-line">{fillBody(pick.body, vals.map((v, i) => v.trim() || `{{${i + 1}}}`))}</p>
                    {pick.buttons.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {pick.buttons.map((b) => (
                          <span key={b} className="text-[11px] px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-800">
                            {b}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
              {pick?.category === 'MARKETING' && <p className="text-[11px] text-slate-500">Es de marketing: WhatsApp la cobra aunque el cliente haya escrito hace poco.</p>}
              {error && <p className="text-xs text-red-600">{error}</p>}
            </div>

            {pick && (
              <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-slate-100">
                <button type="button" onClick={() => setPick(null)} className="text-xs font-semibold text-slate-600 hover:text-slate-900">
                  ← Otras plantillas
                </button>
                <button type="button" onClick={send} disabled={busy || missing} className="h-9 px-4 rounded-lg bg-[#25D366] hover:bg-[#1ebe5a] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60">
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Enviar plantilla
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
