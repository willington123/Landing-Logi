'use client';

// Admin plataforma → Usuarios: everyone with an account, when they last came in, and how to get them back in.
import React, { useMemo, useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Mail, MessageCircle, Search } from 'lucide-react';
import { adminCall, card, field, usePlatformUsers } from '@/components/admin/shared';
import { RECENT_DAYS, ROLE_NAME, seenRecently, type PlatformUser } from '@/lib/platform-users';
import { STATUS_LABEL } from '@/lib/plans';

const PAGE = 50;
const date = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });

function seenText(iso: string | null) {
  if (!iso) return 'Sin ingresos registrados';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return days < 1 ? 'Entró hoy' : days === 1 ? 'Entró hace 1 día' : days < 60 ? `Entró hace ${days} días` : `Entró el ${date(iso)}`;
}

function UserRow({ user, emailEnabled }: { user: PlatformUser; emailEnabled: boolean }) {
  const [busy, setBusy] = useState<'link' | 'email' | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const text = `Hola${user.name ? ` ${user.name.split(/\s+/)[0]}` : ''}, este es tu acceso a Konnexa.\nTu usuario: ${user.email}\nCrea una contraseña nueva aquí (sirve una vez y vence en 24 horas): ${url}`;

  const run = async (action: 'link' | 'email') => {
    if (action === 'email' && !confirm(`¿Enviar a ${user.email} su usuario y un enlace para crear una contraseña nueva?`)) return;
    setBusy(action);
    setMsg(null);
    try {
      const d = await adminCall('/api/admin/users', { userId: user.id, action });
      if (action === 'link') {
        setUrl(d.url);
        setCopied(false);
      } else setMsg({ ok: true, text: `Enviado a ${user.email}. El enlace vence en 24 horas.` });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setMsg({ ok: false, text: 'El navegador no dejó copiar. Selecciona el texto y cópialo a mano.' });
    }
  };
  const btn = 'h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5';

  return (
    <li className="p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="min-w-0 lg:w-[300px] shrink-0">
          <p className="text-[14px] font-medium text-slate-900 truncate">{user.name || 'Sin nombre'}</p>
          <p className="text-[13px] text-slate-600 break-all">{user.email}</p>
          <p className={`text-xs mt-0.5 ${seenRecently(user) ? 'text-emerald-700' : 'text-slate-500'}`}>
            {seenText(user.lastSeen)} · Cuenta desde {date(user.createdAt)}
          </p>
        </div>
        <ul className="flex-1 min-w-0 space-y-1 text-[13px] text-slate-700">
          {user.stores.slice(0, 4).map((s) => (
            <li key={s.id}>
              <b className="font-medium">{s.name}</b> · {ROLE_NAME[s.role] || s.role}
              {s.status && <span className="text-slate-500"> · {STATUS_LABEL[s.status]}</span>}
            </li>
          ))}
          {user.stores.length > 4 && <li className="text-slate-500">y {user.stores.length - 4} más</li>}
          {!user.stores.length && <li className="text-amber-700">Sin tienda: no puede entrar hasta que acepte una invitación.</li>}
          {user.noMail && <li className="text-xs text-slate-500">No quiere recibir comunicados</li>}
        </ul>
        <div className="flex flex-wrap gap-2 shrink-0">
          {emailEnabled && (
            <button className={btn} disabled={Boolean(busy)} onClick={() => run('email')}>
              {busy === 'email' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />} Enviar acceso
            </button>
          )}
          <button className={btn} disabled={Boolean(busy)} onClick={() => run('link')}>
            {busy === 'link' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />} Copiar enlace
          </button>
        </div>
      </div>
      {msg && (
        <p role="status" className={`mt-2 text-[13px] ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>
          {msg.text}
        </p>
      )}
      {url && (
        <div className="mt-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
          <p className="text-xs text-slate-600 mb-2">
            Quien tenga este enlace puede cambiar la contraseña: compártelo solo con {user.name || user.email}.
          </p>
          <textarea readOnly aria-label="Mensaje con el acceso" value={text} rows={4} onFocus={(e) => e.target.select()} className={`${field} w-full py-2 break-all`} />
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={btn} onClick={copy}>
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copiado' : 'Copiar mensaje'}
            </button>
            <a className={btn} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
              <MessageCircle className="w-3.5 h-3.5" /> Enviar por WhatsApp
            </a>
          </div>
        </div>
      )}
    </li>
  );
}

export default function UsersPanel({ onDenied }: { onDenied: () => void }) {
  const { data, error, load } = usePlatformUsers(onDenied);
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all');
  const [limit, setLimit] = useState(PAGE);

  const users = useMemo(() => {
    const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const term = plain(q.trim());
    return (data?.users || []).filter(
      (u) =>
        (show === 'all' || (show === 'recent' ? seenRecently(u) : show === 'away' ? !seenRecently(u) : u.stores.some((s) => s.role === 'owner'))) &&
        (!term || plain([u.name, u.email, ...u.stores.map((s) => s.name)].join(' ')).includes(term)),
    );
  }, [data, q, show]);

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

  const recent = data.users.filter((u) => seenRecently(u)).length;
  return (
    <section className={card}>
      <div className="p-4 border-b border-slate-100">
        <h2 className="text-[15px] font-semibold text-slate-900">Usuarios</h2>
        <p className="text-[13px] text-slate-600 mt-0.5">
          {data.users.length} {data.users.length === 1 ? 'persona tiene' : 'personas tienen'} cuenta · {recent} {recent === 1 ? 'entró' : 'entraron'} en los últimos {RECENT_DAYS} días
        </p>
        {!data.emailEnabled && <p className="text-[13px] text-amber-800 mt-1">Los correos están apagados (falta RESEND_API_KEY en Vercel). Usa “Copiar enlace”.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              className={`${field} h-9 pl-8 w-full`}
              placeholder="Buscar por nombre, correo o tienda"
              aria-label="Buscar usuario"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setLimit(PAGE);
              }}
            />
          </div>
          <select
            className={`${field} h-9`}
            aria-label="Mostrar"
            value={show}
            onChange={(e) => {
              setShow(e.target.value);
              setLimit(PAGE);
            }}
          >
            <option value="all">Todos</option>
            <option value="recent">Entraron en {RECENT_DAYS} días</option>
            <option value="away">Sin entrar en {RECENT_DAYS} días</option>
            <option value="owners">Dueños de tienda</option>
          </select>
        </div>
      </div>
      <ul className="divide-y divide-slate-100">
        {users.slice(0, limit).map((u) => (
          <UserRow key={u.id} user={u} emailEnabled={data.emailEnabled} />
        ))}
      </ul>
      {!users.length && <p className="px-4 py-10 text-center text-sm text-slate-500">No hay usuarios con ese filtro.</p>}
      {users.length > limit && (
        <button onClick={() => setLimit((n) => n + PAGE)} className="w-full py-3 border-t border-slate-100 text-[13px] font-medium text-brand-navy hover:bg-slate-50 rounded-b-2xl">
          Ver más ({users.length - limit})
        </button>
      )}
    </section>
  );
}
