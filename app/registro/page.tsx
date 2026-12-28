'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Loader2, ShoppingBag, Store } from 'lucide-react';
import { AuthHeader, AuthShell, FormError, PasswordField, SubmitButton, TextField, postJson } from '@/components/auth/AuthShell';
import { clearLocalData } from '@/lib/cloud';

export default function SignupPage() {
  const [open, setOpen] = useState<boolean | null>(null);
  const [type, setType] = useState<'store' | 'appointments'>('store');
  const [name, setName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tipo') === 'citas') setType('appointments');
    fetch('/api/auth/state', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setOpen(Boolean(d.signupOpen)))
      .catch(() => setOpen(false));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await postJson('/api/auth/signup', { type, name, storeName, email, password });
      clearLocalData();
      window.location.href = '/dashboard';
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      {open === null ? (
        <Loader2 className="w-5 h-5 animate-spin text-slate-300" />
      ) : (
        <div className="w-full max-w-[380px]">
          <AuthHeader
            icon={<Store className="w-5 h-5" />}
            title={open ? 'Crea tu cuenta' : 'Registro cerrado'}
            subtitle={open ? type === 'store' ? 'Tu panel para vender contraentrega: landings, pedidos y WhatsApp en un solo lugar.' : 'Tu agenda, tu página de reservas y tu WhatsApp en un solo lugar.' : 'Por ahora solo se entra con invitación. Pídele el enlace al dueño de la tienda.'}
          />
          {open && (
            <form onSubmit={submit} className="mt-8 space-y-4">
              <fieldset>
                <legend className="block text-[13px] font-medium text-slate-700 mb-1.5">¿Qué hace tu negocio?</legend>
                <div className="grid grid-cols-2 gap-2">
                  {([['store', 'Vendo productos', ShoppingBag], ['appointments', 'Atiendo con citas', CalendarDays]] as const).map(([k, label, Icon]) => (
                    <label
                      key={k}
                      className={`cursor-pointer rounded-xl border-2 p-3 flex flex-col gap-1.5 text-[13px] font-semibold focus-within:ring-2 focus-within:ring-brand-navy/20 ${type === k ? 'border-brand-blue text-brand-navy bg-brand-blue/5' : 'border-slate-200 text-slate-700'}`}
                    >
                      <input type="radio" name="type" className="sr-only" checked={type === k} onChange={() => setType(k)} />
                      <Icon className="w-5 h-5" /> {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <TextField id="name" label="Tu nombre" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" autoFocus placeholder="Ej. Laura Gómez" />
              <TextField id="store" label={type === 'store' ? 'Nombre de tu tienda' : 'Nombre de tu negocio'} value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder={type === 'store' ? 'Ej. VitaFem' : 'Ej. Barbería El Parche'} />
              <TextField id="email" label="Correo" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="tu@correo.com" />
              <PasswordField id="password" label="Contraseña" value={password} onChange={setPassword} autoComplete="new-password" hint="Mínimo 8 caracteres." />
              <FormError error={error} />
              <SubmitButton busy={busy} disabled={!name || !storeName || !email || password.length < 8} label={type === 'store' ? 'Crear mi tienda' : 'Crear mi agenda'} busyLabel="Creando…" />
              <p className="text-xs text-slate-500 text-center">
                7 días gratis, sin tarjeta. Al crear tu cuenta aceptas los{' '}
                <Link href="/terminos" target="_blank" className="underline underline-offset-2 hover:text-slate-700">
                  Términos del servicio
                </Link>
                .
              </p>
            </form>
          )}
          <p className="mt-6 text-sm text-slate-600 text-center lg:text-left">
            ¿Ya tienes cuenta?{' '}
            <Link href="/login" className="font-semibold text-brand-navy hover:underline">
              Inicia sesión
            </Link>
          </p>
        </div>
      )}
    </AuthShell>
  );
}
