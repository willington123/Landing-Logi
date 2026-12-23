'use client';

// Integraciones → Llamadas: "Llamar" uses the team member's own phone and SIM (nothing to connect). This card only
// explains how to call from the computer through the linked phone.
import React from 'react';
import Link from 'next/link';
import { Phone } from 'lucide-react';

export default function PhoneCallsCard() {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-sm">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
          <Phone className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-slate-900">Llamadas desde tu celular</p>
          <p className="text-[13px] text-slate-500">
            El botón «Llamar» de cada chat y pedido llama con tu propio celular y tu SIM: es una llamada normal, sin costo extra en Konnexa. Al colgar, eliges cómo te fue y queda en las notas del chat.
          </p>
        </div>
      </div>
      <ul className="list-disc pl-5 space-y-1 text-[13px] text-slate-600">
        <li>
          <b>Desde el celular:</b> se abre el marcador con el número listo. Si tu celular tiene dos SIM, elige la del trabajo (o déjala como SIM para llamadas en los ajustes del celular).
        </li>
        <li>
          <b>Desde el computador, hablando por el celular:</b> conecta tu celular en{' '}
          <Link href="/llamadas" className="font-semibold text-brand-blue hover:underline">
            Llamadas
          </Link>
           con la app para Android. «Llamar» hace que tu celular marque solo, con tu SIM.
        </li>
        <li>
          <b>¿Prefieres hablar por el PC?</b> Con Windows, vincula tu celular con la app <b>Enlace Móvil</b> (Phone Link), activa las llamadas y en Llamadas elige «Hablar por: El computador».
        </li>
        <li>
          <b>Desde un Mac:</b> con tu iPhone, activa en el iPhone <b>Ajustes → Teléfono → Llamadas en otros dispositivos</b> y llama desde el Mac.
        </li>
        <li>Si en el computador no se abre nada, usa «copia el número» y márcalo en el celular.</li>
      </ul>
    </div>
  );
}
