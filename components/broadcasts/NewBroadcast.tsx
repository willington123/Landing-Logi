'use client';

// A new mass send, step by step: message, customers, who to leave out, what goes in each blank, and when it goes out.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarClock, ChevronLeft, ChevronRight, Loader2, Search, Send, Smartphone, Upload, Users } from 'lucide-react';
import { fillBody, guessVars, rowVars, type BroadcastRow, type TemplateOption, type VarSource } from '@/lib/broadcast';
import { AD_HOURS_TEXT, adHoursOpen, nextAdTime } from '@/lib/broadcast-hours';
import { compressImage, fileToDataUrl } from '@/lib/image-utils';
import AudiencePicker from './AudiencePicker';
import { Bubble, call, card, chip, input, plural, primary, secondary, when } from './shared';

// What a repeated send, or one to part of another, starts with.
export interface Start {
  name: string;
  template: { name: string; lang: string };
  vars: VarSource[];
  image?: string;
  columns: string[];
  rows: BroadcastRow[];
  followUp?: boolean; // to part of another send: they all got one a moment ago
}
type Row = BroadcastRow & { off?: boolean };
interface Check {
  optOut: Set<string>;
  recent: Set<string>;
  open: Set<string>;
}
const PAGE = 20;
const TEST_PHONE = 'konnexa-test-phone';
const localInput = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export default function NewBroadcast({
  templates,
  templatesError,
  start,
  onCancel,
  onCreated,
}: {
  templates: TemplateOption[] | null;
  templatesError: string | null;
  start?: Start;
  onCancel: () => void;
  onCreated: (id: string, notice?: string) => void;
}) {
  const [name, setName] = useState(start?.name || '');
  const [tKey, setTKey] = useState(start ? `${start.template.name}|${start.template.lang}` : '');
  const [columns, setColumns] = useState<string[]>(start?.columns || []);
  const [rows, setRows] = useState<Row[]>(start?.rows || []);
  const [note, setNote] = useState<string | null>(start ? plural(start.rows.length, 'cliente', 'clientes') : null);
  const [picking, setPicking] = useState(!start?.rows.length);
  const [vars, setVars] = useState<VarSource[]>(start?.vars || []);
  const [touched, setTouched] = useState(Boolean(start));
  const [image, setImage] = useState(start?.image || '');
  const [uploading, setUploading] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [checking, setChecking] = useState(false);
  const [skipRecent, setSkipRecent] = useState(!start?.followUp);
  const [skipOpen, setSkipOpen] = useState(false);
  const [limit, setLimit] = useState<{ limit?: number | null; used24h?: number | null; canSend?: string | null } | null>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [testPhone, setTestPhone] = useState('');
  const [testing, setTesting] = useState<string | null>(null);
  const [later, setLater] = useState(false);
  const [at, setAt] = useState(() => localInput(nextAdTime(Date.now() + 3600_000)));
  const [hours, setHours] = useState<boolean | null>(null); // null = by the template's category
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const t = templates?.find((x) => `${x.name}|${x.lang}` === tKey) || null;
  const marketing = t?.category === 'MARKETING';
  const respectHours = hours ?? marketing;

  useEffect(() => {
    try {
      setTestPhone(localStorage.getItem(TEST_PHONE) || '');
    } catch {}
    call('/api/whatsapp/limits').then(setLimit, () => {});
  }, []);
  const colsKey = columns.join('|');
  useEffect(() => {
    // Guessed from the template's words and the list's columns, until the store changes something by hand.
    if (t && !touched) setVars(guessVars(t.body, t.vars, columns));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.name, t?.lang, colsKey, touched]);

  // Who shouldn't be written to, asked again only when the customers change.
  const phonesKey = useMemo(() => rows.map((r) => r.phone).join(), [rows]);
  useEffect(() => {
    if (!phonesKey) return setCheck(null);
    let old = false;
    setChecking(true);
    call('/api/broadcasts/check', { phones: phonesKey.split(','), recentDays: 7 })
      .then(
        (d) => !old && setCheck({ optOut: new Set(d.optOut), recent: new Set(d.recent), open: new Set(d.open) }),
        (e) => !old && setError(`No se pudo revisar la lista: ${e.message}`),
      )
      .finally(() => !old && setChecking(false));
    return () => {
      old = true;
    };
  }, [phonesKey]);

  const reason = (r: Row): string | null =>
    check?.optOut.has(r.phone) ? 'Pidió no recibir envíos' : skipRecent && check?.recent.has(r.phone) ? 'Recibió otro envío hace menos de 7 días' : skipOpen && check?.open.has(r.phone) ? 'Tiene un pedido en curso' : null;
  const chosen = rows.filter((r) => !r.off && !reason(r));
  const values = (r: BroadcastRow) => rowVars({ vars }, r);
  const blanks = t ? chosen.filter((r) => values(r).slice(0, t.vars).some((v, i) => v === '—' && vars[i].kind !== 'text')).length : 0;
  const sample = chosen[0] || rows[0] || { phone: '', name: 'Laura', cols: columns.map((c) => `[${c}]`), status: 'pending' as const };
  const free = typeof limit?.limit === 'number' ? Math.max(0, limit.limit - (limit.used24h || 0)) : null;

  const q = query.trim().toLowerCase();
  const shown = rows.map((r, i) => ({ r, i })).filter(({ r }) => !q || `${r.name} ${r.phone} ${r.cols.join(' ')}`.toLowerCase().includes(q));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const editRow = (i: number, patch: Partial<Row>) => setRows((all) => all.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const upload = async (f?: File) => {
    if (!f) return;
    setUploading(true);
    setError(null);
    try {
      const data = await compressImage(await fileToDataUrl(f), 1280, 0.85);
      setImage((await call('/api/broadcasts/image', { image: data })).url);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUploading(false);
      if (file.current) file.current.value = '';
    }
  };
  const base = () => ({ template: t ? { name: t.name, lang: t.lang } : null, vars, image });
  const test = async () => {
    setTesting('Enviando…');
    try {
      await call('/api/broadcasts/test', { ...base(), row: { name: sample.name, cols: sample.cols }, phone: testPhone });
      try {
        localStorage.setItem(TEST_PHONE, testPhone);
      } catch {}
      setTesting('WhatsApp aceptó la prueba. Revisa tu celular.');
    } catch (e: any) {
      setTesting(`No salió: ${e.message}`);
    }
  };

  const time = later ? new Date(at).getTime() : Date.now();
  const starts = respectHours && Number.isFinite(time) ? nextAdTime(time) : time;
  const waits = starts > time;
  const create = async (mode: 'draft' | 'go') => {
    if (mode === 'go') {
      const about = `«${t!.name}» a ${plural(chosen.length, 'cliente', 'clientes')}`;
      const cost = marketing ? '\n\nMeta cobra cada mensaje de marketing.' : '';
      if (!confirm(later || waits ? `¿Programar ${about} para ${when(new Date(starts).toISOString())}?${cost}` : `¿Enviar ahora ${about}?${cost}\n\nPuedes pausarlo cuando quieras.`)) return;
    }
    setBusy(mode);
    setError(null);
    try {
      const d = await call<{ broadcast: { id: string }; notStarted: string | null }>('/api/broadcasts', {
        ...base(),
        name,
        columns,
        respectHours,
        rows: chosen.map(({ phone, name, cols }) => ({ phone, name, cols })),
        when: mode === 'draft' ? 'draft' : later || waits ? new Date(starts).toISOString() : 'now',
      });
      onCreated(d.broadcast.id, d.notStarted ? `El envío quedó guardado, pero no salió: ${d.notStarted}` : undefined);
    } catch (e: any) {
      setError(e.message);
      setBusy(null);
    }
  };

  const step = (n: number, title: string) => (
    <h3 className="text-[15px] font-semibold text-slate-900 flex items-center gap-2">
      <span className="w-6 h-6 rounded-full bg-slate-900 text-white text-[12px] inline-flex items-center justify-center">{n}</span> {title}
    </h3>
  );
  const missing = !t ? 'Elige la plantilla.' : !chosen.length ? 'Elige los clientes.' : t.imageHeader && !image ? 'Falta la foto del mensaje.' : vars.slice(0, t.vars).some((v) => v.kind === 'text' && !v.text.trim()) ? 'Falta un texto fijo.' : later && !(time > Date.now()) ? 'Elige una fecha que no haya pasado.' : null;

  return (
    <div className="space-y-4">
      <button type="button" onClick={onCancel} className="text-sm text-slate-600 inline-flex items-center gap-1 hover:text-slate-900">
        <ArrowLeft className="w-4 h-4" /> Envíos masivos
      </button>

      <section className={`${card} space-y-4`}>
        <h2 className="text-lg font-semibold text-slate-900">Nuevo envío</h2>
        <label className="block text-sm text-slate-700">
          Nombre del envío (solo para ti)
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Promo de enero" className={input} />
        </label>
        {step(1, 'El mensaje')}
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <label className="block text-sm text-slate-700">
              Plantilla aprobada
              <select aria-label="Plantilla" value={tKey} onChange={(e) => (setTKey(e.target.value), setTouched(false))} className={input}>
                <option value="">{templates === null ? 'Cargando…' : 'Elige una…'}</option>
                {(templates || []).map((x) => (
                  <option key={`${x.name}|${x.lang}`} value={`${x.name}|${x.lang}`} disabled={!x.supported}>
                    {x.name} · {x.category === 'MARKETING' ? 'Marketing' : x.category === 'UTILITY' ? 'Utilidad' : x.category}
                    {x.supported ? '' : ` (no se puede: ${x.why})`}
                  </option>
                ))}
              </select>
            </label>
            {templatesError && <p className="text-[12.5px] text-red-600">{templatesError}</p>}
            {templates && !templatesError && !templates.length && <p className="text-[12.5px] text-slate-500">No tienes plantillas aprobadas. Créalas en Plantillas.</p>}
            {start && templates && tKey && !t && <p className="text-[12.5px] text-amber-700">La plantilla de ese envío ya no está aprobada: elige otra.</p>}
            {marketing && <p className="text-[12.5px] text-slate-600">Es de marketing: Meta cobra cada mensaje y puede no entregarla a quien ya recibió muchas promociones.</p>}
            {t?.imageHeader && (
              <div className="space-y-2">
                <button type="button" onClick={() => file.current?.click()} disabled={uploading} className={secondary}>
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} {image ? 'Cambiar foto' : 'Subir foto'}
                </button>
                <input ref={file} type="file" accept="image/*" aria-label="Foto del mensaje" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
                <label className="block text-[12px] text-slate-600">
                  o pega su enlace
                  <input value={image} onChange={(e) => setImage(e.target.value.trim())} placeholder="https://…/foto.jpg" className={input} />
                </label>
              </div>
            )}
          </div>
          {t ? (
            <Bubble text={rows.length ? fillBody(t.body, values(sample)) : t.body} photo={t.imageHeader} image={image} buttons={t.buttons} />
          ) : (
            <div className="rounded-xl bg-slate-50 p-4 text-[13px] text-slate-500">Aquí ves el mensaje como le llega al cliente.</div>
          )}
        </div>
      </section>

      <section className={`${card} space-y-4`}>
        {step(2, 'Los clientes')}
        {note && !picking && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-700">
              <Users className="w-4 h-4 inline mr-1 text-slate-400" /> {note}.
            </p>
            <button type="button" onClick={() => setPicking(true)} className={secondary}>
              Cambiar clientes
            </button>
          </div>
        )}
        {picking && (
          <AudiencePicker
            onList={(l, n, s) => {
              setColumns(l.columns);
              setRows(l.rows);
              setNote(n);
              setSkipOpen(s !== 'orders'); // sends to orders are often about those very orders
              setSkipRecent(true);
              setTouched(false);
              setPage(0);
              setQuery('');
              setPicking(false);
            }}
          />
        )}
        {rows.length > 0 && !picking && (
          <div className="rounded-xl bg-slate-50 p-4 space-y-2 text-sm text-slate-700">
            <p className="font-medium text-slate-900">No escribirles a</p>
            {checking && !check ? (
              <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
            ) : (
              <>
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={skipRecent} onChange={(e) => setSkipRecent(e.target.checked)} className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>Quienes recibieron otro envío masivo en los últimos 7 días ({check?.recent.size || 0})</span>
                </label>
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={skipOpen} onChange={(e) => setSkipOpen(e.target.checked)} className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>Quienes tienen un pedido en curso ({check?.open.size || 0})</span>
                </label>
                <label className="flex items-start gap-2 text-slate-500">
                  <input type="checkbox" checked disabled className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>Quienes pidieron no recibir envíos ({check?.optOut.size || 0})</span>
                </label>
              </>
            )}
            <p className="pt-1 font-semibold text-slate-900">
              Van a recibirlo {plural(chosen.length, 'cliente', 'clientes')} de {rows.length.toLocaleString('es-CO')}
            </p>
          </div>
        )}
        {free !== null && chosen.length > free && (
          <p className="text-[13px] text-amber-700">
            Meta le permite a tu número escribirles primero a {limit!.limit!.toLocaleString('es-CO')} clientes cada 24 horas y te quedan {free.toLocaleString('es-CO')}. Los demás darían error: divide el envío en varios días.
          </p>
        )}
        {limit?.canSend === 'BLOCKED' && <p className="text-[13px] text-red-600">Meta tiene bloqueados los envíos de tu número. Revísalo en Integraciones → WhatsApp antes de enviar.</p>}
      </section>

      {rows.length > 0 && t && !picking && (
        <section className={`${card} space-y-4`}>
          {step(3, 'Revisa los datos')}
          {t.vars > 0 && (
            <div className="space-y-2">
              <p className="text-[13px] text-slate-600">Konnexa eligió qué va en cada dato según la plantilla. Cámbialo solo si no corresponde.</p>
              {vars.slice(0, t.vars).map((v, i) => (
                <div key={i} className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <span className="w-14 text-[13px] font-mono text-sky-700">{`{{${i + 1}}}`}</span>
                  <select
                    aria-label={`Dato ${i + 1}`}
                    value={v.kind === 'col' ? `col:${v.col}` : v.kind}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTouched(true);
                      setVars((all) => all.map((x, k) => (k !== i ? x : val === 'name' ? { kind: 'name' } : val === 'text' ? { kind: 'text', text: '' } : { kind: 'col', col: Number(val.split(':')[1]) })));
                    }}
                    className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-[13px]"
                  >
                    <option value="name">Nombre del cliente</option>
                    {columns.map((c, k) => (
                      <option key={k} value={`col:${k}`}>
                        {c}
                      </option>
                    ))}
                    <option value="text">Texto fijo (igual para todos)…</option>
                  </select>
                  {v.kind === 'text' ? (
                    <input
                      aria-label={`Texto del dato ${i + 1}`}
                      value={v.text}
                      onChange={(e) => (setTouched(true), setVars((all) => all.map((x, k) => (k === i ? { kind: 'text', text: e.target.value } : x))))}
                      placeholder="Ej.: Bálsamo Rosa"
                      className="sm:flex-1 h-10 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]"
                    />
                  ) : (
                    <span className="text-[13px] text-slate-500 truncate">{values(sample)[i]}</span>
                  )}
                </div>
              ))}
            </div>
          )}
          {blanks > 0 && <p className="text-[13px] text-amber-700">A {plural(blanks, 'cliente le falta', 'clientes les falta')} algún dato: en su mensaje saldría una raya «—». Complétalo abajo o desmárcalos.</p>}
          <label className="relative block">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={query} onChange={(e) => (setQuery(e.target.value), setPage(0))} placeholder="Buscar cliente" aria-label="Buscar cliente" className="w-full h-10 rounded-lg border border-slate-200 pl-9 pr-3 text-sm" />
          </label>
          <div className="space-y-2">
            {shown.slice(page * PAGE, (page + 1) * PAGE).map(({ r, i }) => (
              <RowCard key={r.phone} r={r} columns={columns} why={reason(r)} text={fillBody(t.body, values(r))} onChange={(p) => editRow(i, p)} />
            ))}
          </div>
          {pages > 1 && <Pager page={page} pages={pages} onPage={setPage} />}
        </section>
      )}

      {rows.length > 0 && t && !picking && (
        <section className={`${card} space-y-5`}>
          {step(4, 'Prueba y envía')}
          <div className="space-y-2">
            <p className="text-sm text-slate-700">Primero mándatelo a ti, con los datos de {sample.name || 'un cliente'}.</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[12px] text-slate-600 flex-1 min-w-[170px] max-w-xs">
                Tu celular
                <input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} inputMode="tel" placeholder="300 123 4567" className={input} />
              </label>
              <button type="button" onClick={test} disabled={!testPhone.trim() || testing === 'Enviando…'} className={secondary}>
                <Smartphone className="w-4 h-4" /> Enviar prueba
              </button>
            </div>
            {testing && <p className={`text-[13px] ${testing.startsWith('No salió') ? 'text-red-600' : 'text-slate-600'}`}>{testing}</p>}
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={!later} onClick={() => setLater(false)} className={chip(!later)}>
                <Send className="w-3.5 h-3.5" /> Enviar ahora
              </button>
              <button type="button" aria-pressed={later} onClick={() => setLater(true)} className={chip(later)}>
                <CalendarClock className="w-3.5 h-3.5" /> Programar
              </button>
            </div>
            {later && (
              <label className="block text-[12px] text-slate-600 max-w-xs">
                Fecha y hora
                <input type="datetime-local" value={at} min={localInput(Date.now())} onChange={(e) => setAt(e.target.value)} className={input} />
                <span className="mt-1 block">Sale entre esa hora y unos 5 minutos después.</span>
              </label>
            )}
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={respectHours} onChange={(e) => setHours(e.target.checked)} className="w-4 h-4 mt-0.5 shrink-0" />
              <span>
                Enviar solo en el horario permitido para publicidad
                <span className="block text-[12px] text-slate-500">En Colombia (Ley 2300 de 2023): {AD_HOURS_TEXT}. Si se cierra el horario, el envío espera y sigue solo.</span>
              </span>
            </label>
            {marketing && !respectHours && !adHoursOpen(time || Date.now()) && <p className="text-[13px] text-amber-700">Es publicidad y a esa hora la ley no permite enviarla.</p>}
            {waits && <p className="text-[13px] text-sky-800">A esa hora el horario está cerrado: sale el {when(new Date(starts).toISOString())}</p>}
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => create('go')} disabled={Boolean(busy || missing || checking)} className="h-11 px-5 rounded-xl bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
              {busy === 'go' ? <Loader2 className="w-4 h-4 animate-spin" /> : later || waits ? <CalendarClock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              {later || waits ? 'Programar' : 'Enviar'} a {plural(chosen.length, 'cliente', 'clientes')}
            </button>
            <button type="button" onClick={() => create('draft')} disabled={Boolean(busy || missing)} className={secondary}>
              {busy === 'draft' && <Loader2 className="w-4 h-4 animate-spin" />} Guardar sin enviar
            </button>
            {missing && <span className="text-[13px] text-slate-500">{missing}</span>}
          </div>
        </section>
      )}
      {error && !(rows.length > 0 && t && !picking) && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

function RowCard({ r, columns, why, text, onChange }: { r: Row; columns: string[]; why: string | null; text: string; onChange: (p: Partial<Row>) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`rounded-xl border p-3 ${r.off || why ? 'border-slate-100 bg-slate-50' : 'border-slate-200 bg-white'}`}>
      <div className="flex items-start gap-3">
        <input type="checkbox" aria-label={`Incluir ${r.name || r.phone}`} checked={!r.off && !why} disabled={Boolean(why)} onChange={(e) => onChange({ off: !e.target.checked })} className="w-4 h-4 mt-1 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-medium text-slate-900">
            {r.name || 'Sin nombre'} <span className="font-normal text-slate-500">+{r.phone}</span>
          </p>
          {why ? <p className="text-[12px] text-amber-700">{why}</p> : <p className={`text-[12.5px] text-slate-600 ${open ? 'whitespace-pre-wrap' : 'truncate'}`}>{text}</p>}
        </div>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="h-8 px-2 text-[12.5px] font-medium text-slate-600 hover:text-slate-900">
          {open ? 'Cerrar' : 'Ver y editar'}
        </button>
      </div>
      {open && (
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {['Nombre', ...columns].map((c, j) => (
            <label key={j} className="block text-[12px] text-slate-600">
              {c}
              <input
                value={j ? r.cols[j - 1] || '' : r.name}
                onChange={(e) => onChange(j ? { cols: columns.map((_, k) => (k === j - 1 ? e.target.value : r.cols[k] || '')) } : { name: e.target.value })}
                className="mt-0.5 block w-full h-9 rounded-lg border border-slate-200 px-2 text-[13px] text-slate-800"
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const b = 'h-9 w-9 rounded-lg border border-slate-200 inline-flex items-center justify-center text-slate-600 disabled:opacity-40';
  return (
    <div className="flex items-center justify-center gap-3 text-[13px] text-slate-600">
      <button type="button" aria-label="Página anterior" disabled={!page} onClick={() => onPage(page - 1)} className={b}>
        <ChevronLeft className="w-4 h-4" />
      </button>
      Página {page + 1} de {pages}
      <button type="button" aria-label="Página siguiente" disabled={page >= pages - 1} onClick={() => onPage(page + 1)} className={b}>
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
}
