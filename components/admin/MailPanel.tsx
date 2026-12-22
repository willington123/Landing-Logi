'use client';

// Admin plataforma → Comunicados: one email to many people, each in their own copy.
import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { adminCall, card, field, usePlatformUsers } from '@/components/admin/shared';
import { AUDIENCE_ROLE, AUDIENCE_STORE, MAIL_LIMITS, audienceUsers, cleanDraft, type Audience, type MailSummary } from '@/lib/platform-users';

const EMPTY = { subject: '', message: '', buttonLabel: '', buttonUrl: '' };
const newId = () => Date.now().toString(36).padStart(9, '0') + Math.random().toString(36).slice(2, 8);
const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function MailPanel({ onDenied }: { onDenied: () => void }) {
  const { data, error, load } = usePlatformUsers(onDenied);
  const [draft, setDraft] = useState(EMPTY);
  const [audience, setAudience] = useState<Audience>({ role: 'all', store: 'all' });
  const [mails, setMails] = useState<MailSummary[]>([]);
  const [mailsError, setMailsError] = useState('');
  const [busy, setBusy] = useState<'test' | 'send' | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const id = useRef(newId());
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    adminCall('/api/admin/mail')
      .then((d) => setMails(d.mails))
      .catch((e) => setMailsError(e.message));
    return () => {
      alive.current = false;
    };
  }, []);

  if (!data)
    return (
      <div className="py-16 text-center text-sm text-slate-500">
        {error ? (
          <>
            {error}{' '}
            <button onClick={load} className="font-medium text-brand-navy underline">
              Intentar de nuevo
            </button>
          </>
        ) : (
          <Loader2 className="w-5 h-5 animate-spin mx-auto" />
        )}
      </div>
    );

  const { to, noMail } = audienceUsers(data.users, audience);
  const people = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;
  const put = (m: MailSummary) => setMails((l) => (l.some((x) => x.id === m.id) ? l.map((x) => (x.id === m.id ? m : x)) : [m, ...l]));

  // Asks for one batch after another until it ends or the email service stops it.
  const deliver = async (m: MailSummary) => {
    let cur = m;
    while (alive.current && cur.done < cur.total) {
      cur = (await adminCall('/api/admin/mail', { action: 'next', id: m.id })).mail;
      put(cur);
      if (cur.pausedBy) return setMsg({ ok: false, text: cur.pausedBy });
    }
    if (cur.done >= cur.total) setMsg({ ok: true, text: `Listo: ${cur.total - cur.failed.length} de ${cur.total} correos enviados.` });
  };
  const guard = async (kind: 'test' | 'send', fn: () => Promise<void>) => {
    setBusy(kind);
    setMsg(null);
    try {
      await fn();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
      if (e.status === 409) load();
    } finally {
      setBusy(null);
    }
  };
  const check = () => {
    const c = cleanDraft(draft);
    if (typeof c === 'string') setMsg({ ok: false, text: c });
    return typeof c === 'string' ? null : c;
  };
  const test = () => {
    const c = check();
    if (c)
      guard('test', async () => {
        const d = await adminCall('/api/admin/mail', { action: 'test', ...c });
        setMsg({ ok: true, text: `Prueba enviada a ${d.email}. Revisa también el spam.` });
      });
  };
  const send = () => {
    const c = check();
    if (!c || !confirm(`¿Enviar «${c.subject}» a ${people(to.length)}? Los correos enviados no se pueden deshacer.`)) return;
    guard('send', async () => {
      const { mail } = await adminCall('/api/admin/mail', { action: 'create', id: id.current, audience, expected: to.length, ...c });
      id.current = newId();
      setDraft(EMPTY);
      put(mail);
      await deliver(mail);
    });
  };
  const label = 'block text-[13px] font-medium text-slate-700 mb-1';
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  return (
    <div className="space-y-6">
      <section className={`${card} p-4 sm:p-5`}>
        <h2 className="text-[15px] font-semibold text-slate-900">Nuevo comunicado por correo</h2>
        <p className="text-[13px] text-slate-600 mt-0.5">Cada persona recibe su propio correo y empieza con su nombre. Nadie ve las direcciones de los demás.</p>
        {!data.emailEnabled ? (
          <p className="mt-3 rounded-xl bg-amber-50 text-amber-800 text-[13px] px-3 py-2.5">
            Los correos están apagados. Falta poner <code>RESEND_API_KEY</code> y <code>EMAIL_FROM</code> en Vercel.
          </p>
        ) : (
          !data.emailFrom && (
            <p className="mt-3 rounded-xl bg-amber-50 text-amber-800 text-[13px] px-3 py-2.5">
              Falta <code>EMAIL_FROM</code> en Vercel con un dominio verificado en Resend. Sin eso, Resend solo deja escribirle al correo de tu cuenta de Resend.
            </p>
          )
        )}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label>
            <span className={label}>¿A quién?</span>
            <select className={`${field} h-10 w-full`} value={audience.role} onChange={(e) => setAudience((a) => ({ ...a, role: e.target.value as Audience['role'] }))}>
              {Object.entries(AUDIENCE_ROLE).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className={label}>¿De qué tiendas?</span>
            <select className={`${field} h-10 w-full`} value={audience.store} onChange={(e) => setAudience((a) => ({ ...a, store: e.target.value as Audience['store'] }))}>
              {Object.entries(AUDIENCE_STORE).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="sm:col-span-2">
            <span className={label}>Asunto</span>
            <input className={`${field} h-10 w-full`} maxLength={MAIL_LIMITS.subject} value={draft.subject} onChange={set('subject')} placeholder="Ej. Novedades de Konnexa en enero" />
          </label>
          <label className="sm:col-span-2">
            <span className={label}>Mensaje</span>
            <textarea className={`${field} w-full py-2 leading-relaxed`} rows={8} maxLength={MAIL_LIMITS.message} value={draft.message} onChange={set('message')} placeholder="Escribe sin el saludo: el correo ya empieza con «Hola» y el nombre." />
          </label>
          <label>
            <span className={label}>Texto del botón (opcional)</span>
            <input className={`${field} h-10 w-full`} maxLength={MAIL_LIMITS.button} value={draft.buttonLabel} onChange={set('buttonLabel')} placeholder="Ej. Ver cómo funciona" />
          </label>
          <label>
            <span className={label}>Enlace del botón</span>
            <input className={`${field} h-10 w-full`} type="url" value={draft.buttonUrl} onChange={set('buttonUrl')} placeholder="https://" />
          </label>
        </div>
        <p className="mt-4 text-[13px] text-slate-700">
          Lo recibirán <b>{people(to.length)}</b>.{noMail > 0 && ` ${people(noMail)} más ${noMail === 1 ? 'pidió' : 'pidieron'} no recibir comunicados.`}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={send}
            disabled={Boolean(busy) || !data.emailEnabled || !to.length}
            className="h-10 px-4 rounded-lg bg-brand-navy text-white text-[13px] font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} {busy === 'send' ? 'Enviando…' : `Enviar a ${people(to.length)}`}
          </button>
          <button
            onClick={test}
            disabled={Boolean(busy) || !data.emailEnabled}
            className="h-10 px-4 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {busy === 'test' && <Loader2 className="w-4 h-4 animate-spin" />} Enviarme una prueba
          </button>
        </div>
        {busy === 'send' && <p className="mt-2 text-[13px] text-slate-600">No cierres esta página hasta que termine.</p>}
        {msg && (
          <p role="status" className={`mt-2 text-[13px] ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>
            {msg.text}
          </p>
        )}
      </section>

      <section className={card}>
        <h2 className="p-4 border-b border-slate-100 text-[15px] font-semibold text-slate-900">Últimos comunicados</h2>
        <ul className="divide-y divide-slate-100">
          {mails.map((m) => (
            <li key={m.id} className="p-4 flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-[14px] font-medium text-slate-900 break-words">{m.subject}</p>
                <p className="text-xs text-slate-500">
                  {when(m.createdAt)} · {AUDIENCE_ROLE[m.audience.role]} · {AUDIENCE_STORE[m.audience.store].toLowerCase()}
                </p>
                {m.failed.length > 0 && <p className="text-xs text-red-600 mt-1 break-all">Dirección no válida: {m.failed.join(', ')}</p>}
                {m.done < m.total && m.pausedBy && <p className="text-xs text-amber-800 mt-1">{m.pausedBy}</p>}
              </div>
              <p className="text-[13px] text-slate-700 tabular-nums">
                {m.done - m.failed.length} de {m.total} enviados
              </p>
              {m.done < m.total && !busy && (
                <button onClick={() => guard('send', () => deliver(m))} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50">
                  Seguir enviando
                </button>
              )}
            </li>
          ))}
        </ul>
        {!mails.length && <p className="px-4 py-8 text-center text-sm text-slate-500">{mailsError || 'Aquí verás los comunicados que envíes.'}</p>}
      </section>
    </div>
  );
}
