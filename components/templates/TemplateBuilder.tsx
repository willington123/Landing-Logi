'use client';

// Guided form to create a WhatsApp template: insert data with one tap, an example for each, reply buttons
// as a list, Meta's usual rejections explained, and a live preview of what the customer gets.
import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Plus, Send, Sparkles, X } from 'lucide-react';
import { MAX_BUTTON_CHARS, MAX_BUTTONS, STARTERS, VAR_KINDS, renumber, templateProblems, varNumbers, type Starter } from '@/lib/template-builder';

const input = 'w-full h-9 text-[13px] bg-white border border-slate-200 rounded-lg px-3 outline-none focus:border-brand-navy/40 focus:ring-2 focus:ring-brand-navy/10';
const label = 'block text-[12px] font-semibold text-slate-700 mb-1';
const help = 'text-[11px] text-slate-500';
const BUTTON_IDEAS = ['Confirmar pedido', 'Cancelar', 'Sí, me interesa', 'No, gracias', 'Quiero más info', 'Hablar con un asesor'];

interface VarInfo {
  label: string;
  example: string;
}

export default function TemplateBuilder({
  existing,
  busy,
  onSubmit,
  onCancel,
}: {
  existing: string[];
  busy: boolean;
  onSubmit: (t: { name: string; language: string; category: string; body: string; examples: string[]; buttons: string[] }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<'UTILITY' | 'MARKETING'>('UTILITY');
  const [language, setLanguage] = useState('es');
  const [body, setBody] = useState('');
  const [vars, setVars] = useState<Record<number, VarInfo>>({});
  const [buttons, setButtons] = useState<string[]>([]);
  const ref = useRef<HTMLTextAreaElement>(null);

  const nums = useMemo(() => varNumbers(body), [body]);
  const info = (n: number): VarInfo => vars[n] || { label: `Dato ${n}`, example: '' };
  const examples = nums.slice().sort((a, b) => a - b).map((n) => info(n).example);
  const problems = templateProblems({ body, buttons, category, examples });
  const nameTaken = existing.includes(name);
  const nameOk = /^[a-z0-9_]{1,512}$/.test(name) && !nameTaken;

  const start = (s: Starter) => {
    setName(existing.includes(s.name) ? `${s.name}_2` : s.name);
    setCategory(s.category);
    setBody(s.body);
    const v: Record<number, VarInfo> = {};
    s.vars.forEach((id, i) => {
      const k = VAR_KINDS.find((x) => x.id === id)!;
      v[i + 1] = { label: k.label, example: k.example };
    });
    setVars(v);
    setButtons(s.buttons);
  };

  // Puts the next {{n}} where the cursor is, remembering what it is and a sample value.
  const insert = (kindId: string) => {
    const k = VAR_KINDS.find((x) => x.id === kindId)!;
    const n = (nums.length ? Math.max(...nums) : 0) + 1;
    const el = ref.current;
    const at = el ? el.selectionStart : body.length;
    const end = el ? el.selectionEnd : body.length;
    const before = body.slice(0, at);
    const tag = `${before && !/\s$/.test(before) ? ' ' : ''}{{${n}}}`;
    const next = before + tag + body.slice(end);
    setBody(next);
    setVars((v) => ({ ...v, [n]: { label: k.id === 'other' ? `Dato ${n}` : k.label, example: k.example } }));
    requestAnimationFrame(() => {
      el?.focus();
      const pos = (before + tag).length;
      el?.setSelectionRange(pos, pos);
    });
  };

  const fixOrder = () => {
    const r = renumber(body);
    setBody(r.body);
    setVars((v) => {
      const out: Record<number, VarInfo> = {};
      for (const [oldN, newN] of Object.entries(r.map)) out[newN] = v[Number(oldN)] || { label: `Dato ${newN}`, example: '' };
      return out;
    });
  };

  const preview = body.split(/(\{\{\d+\}\})/g);
  const canSend = nameOk && body.trim().length >= 5 && problems.length === 0 && !busy;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-semibold text-slate-900">Crear tu propia plantilla</h3>
          <p className={help}>Escribe el mensaje, inserta los datos del cliente con los botones y revisa a la derecha cómo le llega. Meta la revisa (suele tardar minutos).</p>
        </div>
        <button type="button" onClick={onCancel} className="p-1 text-slate-400 hover:text-slate-700" aria-label="Cerrar">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* starters */}
      <div>
        <p className={label}>
          <Sparkles className="w-3.5 h-3.5 inline -mt-0.5 mr-1 text-amber-500" />
          Empieza con un ejemplo (lo puedes cambiar)
        </p>
        <div className="flex flex-wrap gap-1.5">
          {STARTERS.map((s) => (
            <button key={s.name} type="button" onClick={() => start(s)} className="h-8 px-3 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[12px] font-medium text-slate-700">
              {s.title} <span className="text-[10px] text-slate-400">· {s.category === 'UTILITY' ? 'Utilidad' : 'Marketing'}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_300px] gap-5">
        <div className="space-y-4 min-w-0">
          {/* 1. type */}
          <div>
            <p className={label}>1. ¿Para qué es?</p>
            <div className="grid sm:grid-cols-2 gap-2">
              {(
                [
                  ['UTILITY', 'Utilidad', 'Avisos de un pedido: confirmar, en camino, novedad. Más barata y llega mejor.'],
                  ['MARKETING', 'Marketing', 'Ofertas, descuentos, seguimiento a interesados. Cuesta más y Meta la limita.'],
                ] as const
              ).map(([id, title, text]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCategory(id)}
                  className={`text-left rounded-lg border p-2.5 ${category === id ? 'border-slate-900 ring-1 ring-slate-900 bg-slate-50' : 'border-slate-200 hover:bg-slate-50'}`}
                >
                  <p className="text-[13px] font-semibold text-slate-900">{title}</p>
                  <p className="text-[11px] text-slate-500">{text}</p>
                </button>
              ))}
            </div>
          </div>

          {/* 2. message */}
          <div>
            <p className={label}>2. Escribe el mensaje</p>
            <textarea
              ref={ref}
              className={`${input} h-auto py-2 leading-relaxed`}
              rows={4}
              maxLength={1100}
              placeholder="Hola {{1}}, tu pedido de {{2}} ya va en camino 🚚 ¡Gracias por tu compra!"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="flex items-center justify-between mt-1">
              <p className={help}>Toca un dato para ponerlo donde está el cursor. Konnexa lo llena con los datos de cada cliente al enviar.</p>
              <span className={`text-[11px] ${body.length > 1024 ? 'text-red-600' : 'text-slate-400'}`}>{body.length}/1024</span>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {VAR_KINDS.map((k) => (
                <button key={k.id} type="button" onClick={() => insert(k.id)} className="h-7 px-2.5 rounded-full bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-200 hover:bg-sky-100 text-[12px] font-medium inline-flex items-center gap-1">
                  <Plus className="w-3 h-3" /> {k.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. examples */}
          {nums.length > 0 && (
            <div>
              <p className={label}>3. Ejemplo de cada dato</p>
              <p className={`${help} mb-2`}>Meta pide un ejemplo real de cada dato para aprobarla. Al enviar, Konnexa pone el dato de cada cliente.</p>
              <div className="space-y-1.5">
                {nums
                  .slice()
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <div key={n} className="grid grid-cols-[52px_1fr_1fr] gap-2 items-center">
                      <span className="text-[11px] font-mono px-1.5 py-1 rounded bg-sky-100 text-sky-800 text-center">{`{{${n}}}`}</span>
                      <input className={input} value={info(n).label} onChange={(e) => setVars((v) => ({ ...v, [n]: { ...info(n), label: e.target.value } }))} aria-label={`Qué es el dato ${n}`} />
                      <input
                        className={`${input} ${info(n).example.trim() ? '' : 'border-amber-300'}`}
                        placeholder="Ejemplo"
                        value={info(n).example}
                        onChange={(e) => setVars((v) => ({ ...v, [n]: { ...info(n), example: e.target.value } }))}
                        aria-label={`Ejemplo del dato ${n}`}
                      />
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* 4. buttons */}
          <div>
            <p className={label}>{nums.length ? '4' : '3'}. Botones de respuesta (opcional)</p>
            <p className={`${help} mb-2`}>El cliente toca uno y te llega ese texto en Mensajes, donde lo atiendes tú o la IA. Hasta {MAX_BUTTONS}, de máximo {MAX_BUTTON_CHARS} letras.</p>
            <div className="space-y-1.5">
              {buttons.map((b, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    className={`${input} ${b.length > MAX_BUTTON_CHARS ? 'border-red-400' : ''}`}
                    value={b}
                    maxLength={40}
                    placeholder={`Botón ${i + 1}`}
                    onChange={(e) => setButtons((x) => x.map((y, k) => (k === i ? e.target.value : y)))}
                  />
                  <span className="text-[11px] text-slate-400 w-10 text-right">{b.length}/{MAX_BUTTON_CHARS}</span>
                  <button type="button" onClick={() => setButtons((x) => x.filter((_, k) => k !== i))} className="p-1 text-slate-400 hover:text-red-600" aria-label="Quitar botón">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            {buttons.length < MAX_BUTTONS && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                <button type="button" onClick={() => setButtons((x) => [...x, ''])} className="h-7 px-2.5 rounded-full border border-slate-300 text-[12px] font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1">
                  <Plus className="w-3 h-3" /> Agregar botón
                </button>
                {BUTTON_IDEAS.filter((x) => !buttons.includes(x)).map((x) => (
                  <button key={x} type="button" onClick={() => setButtons((b) => [...b, x])} className="h-7 px-2.5 rounded-full bg-slate-100 text-[12px] text-slate-600 hover:bg-slate-200">
                    {x}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 5. name */}
          <div className="grid sm:grid-cols-[1fr_180px] gap-2">
            <label className="block">
              <span className={label}>{nums.length ? '5' : '4'}. Nombre interno</span>
              <input className={`${input} font-mono ${nameTaken ? 'border-red-400' : ''}`} placeholder="pedido_en_camino" value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))} />
              <span className={nameTaken ? 'text-[11px] text-red-600' : help}>{nameTaken ? 'Ya tienes una plantilla con ese nombre.' : 'Solo lo ves tú. Minúsculas y guion bajo.'}</span>
            </label>
            <label className="block">
              <span className={label}>Idioma</span>
              <select className={input} value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option value="es">Español</option>
                <option value="es_CO">Español (Colombia)</option>
                <option value="es_MX">Español (México)</option>
                <option value="en_US">Inglés</option>
              </select>
            </label>
          </div>
        </div>

        {/* preview */}
        <div className="space-y-2 lg:sticky lg:top-4 self-start">
          <p className={label}>Así le llega al cliente</p>
          <div className="rounded-xl bg-[#efeae2] p-3">
            <div className="bg-white rounded-lg shadow-sm overflow-hidden">
              <p className="px-3 py-2 text-[13px] text-slate-800 whitespace-pre-wrap break-words min-h-[40px]">
                {body.trim() ? (
                  preview.map((p, i) => {
                    const m = p.match(/^\{\{(\d+)\}\}$/);
                    if (!m) return <React.Fragment key={i}>{p}</React.Fragment>;
                    const v = info(Number(m[1]));
                    return (
                      <span key={i} className="px-0.5 rounded bg-sky-100 text-sky-900" title={v.label}>
                        {v.example || `[${v.label}]`}
                      </span>
                    );
                  })
                ) : (
                  <span className="text-slate-400">Tu mensaje aparecerá aquí.</span>
                )}
              </p>
              {buttons.filter((b) => b.trim()).length > 0 && (
                <div className="border-t border-slate-100 divide-y divide-slate-100">
                  {buttons
                    .filter((b) => b.trim())
                    .map((b, i) => (
                      <p key={i} className="text-center text-[13px] text-sky-600 font-medium py-1.5">
                        {b}
                      </p>
                    ))}
                </div>
              )}
            </div>
          </div>
          <p className={help}>Lo resaltado en azul es un dato que cambia en cada cliente.</p>

          {problems.length > 0 && body.trim() && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 space-y-1.5">
              {problems.map((p, i) => (
                <p key={i} className="text-[11px] text-amber-900 flex gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                  <span>
                    {p.text}{' '}
                    {p.fix === 'renumber' && (
                      <button type="button" onClick={fixOrder} className="font-semibold underline">
                        Ordenar
                      </button>
                    )}
                  </span>
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
        <button
          type="button"
          disabled={!canSend}
          onClick={() => onSubmit({ name, language, category, body: body.trim(), examples, buttons: buttons.map((b) => b.trim()).filter(Boolean) })}
          className="h-9 px-4 mt-3 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Enviar a revisión de Meta
        </button>
        <button type="button" onClick={onCancel} className="h-9 px-3 mt-3 text-[13px] text-slate-500">
          Cancelar
        </button>
        {!canSend && !busy && (
          <span className="text-[11px] text-slate-400 mt-3">{!body.trim() ? 'Escribe el mensaje.' : !nameOk && !nameTaken ? 'Ponle un nombre interno.' : problems.length ? 'Revisa los avisos de la derecha.' : ''}</span>
        )}
      </div>
    </div>
  );
}
