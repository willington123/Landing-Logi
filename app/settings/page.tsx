'use client';

import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import { logiStore } from '@/lib/store';
import { pushSettings, CLOUD_SYNC_EVENT } from '@/lib/cloud';
import Sidebar from '@/components/layout/Sidebar';
import { ManagerFields, ManagersNote } from '@/components/account/ManagersOnly';
import Header from '@/components/layout/Header';
import LandingWizardModal from '@/components/landings/LandingWizardModal';
import TeamSettings from '@/components/account/TeamSettings';
import StoreLogo from '@/components/account/StoreLogo';
import DomainsCard from '@/components/account/DomainsCard';
import { PushAlertsRow } from '@/components/layout/PushAlerts';
import {
  Settings,
  Store,
  DollarSign,
  ShieldCheck,
  Users,
  Bell,
  Save,
  CheckCircle2,
} from 'lucide-react';

export default function SettingsPage() {
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [storeName, setStoreName] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [currency, setCurrency] = useState('COP');
  const [defaultGuaranteeDays, setDefaultGuaranteeDays] = useState(30);
  const [metaPixelId, setMetaPixelId] = useState('');
  const [capiOn, setCapiOn] = useState<boolean | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    const load = () => {
    const st = logiStore.getStoreSettings();
    setStoreName(st.storeName);
    setSupportPhone(st.supportPhone);
    setSupportEmail(st.supportEmail);
    setCurrency(st.currency);
    setDefaultGuaranteeDays(st.guaranteeDays);
    setMetaPixelId(st.metaPixelId);
    };
    load();
    fetch('/api/status')
      .then((r) => r.json())
      .then((d) => setCapiOn(Boolean(d.capi)))
      .catch(() => setCapiOn(false));
    window.addEventListener(CLOUD_SYNC_EVENT, load);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, load);
  }, []);

  const [saveError, setSaveError] = useState<string | null>(null);
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      storeName: storeName.trim(),
      supportPhone: supportPhone.trim(),
      supportEmail: supportEmail.trim(),
      currency,
      guaranteeDays: Number(defaultGuaranteeDays) || 30,
      metaPixelId: metaPixelId.trim(),
    };
    setSaveError(null);
    try {
      await pushSettings(next);
    } catch (err: any) {
      setSaveError(err?.message || 'No se pudo guardar.');
      return;
    }
    logiStore.saveStoreSettings(next);
    // The store name is also the account's name (shown in the menu and invitations).
    if (next.storeName) fetch('/api/account', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: next.storeName }) }).catch(() => {});
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2500);
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar onOpenWizard={() => setIsWizardOpen(true)} />

      <div className="flex-1 flex flex-col min-w-0">
        <Header onOpenWizard={() => setIsWizardOpen(true)} title="Configuración" />

        <main className="px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-6 max-w-4xl mx-auto w-full">
          <div>
            <p className="text-sm text-slate-500">
              Configura los valores por defecto que heredarán todas tus landing pages y agentes de voz.
            </p>
          </div>

          <Link href="/agenda" className="block bg-white rounded-2xl border border-slate-200 p-4 shadow-sm mb-6 hover:border-[#0A6CF0]/40">
            <p className="text-[14px] font-semibold text-slate-900">¿Tu negocio trabaja con citas?</p>
            <p className="text-xs text-slate-500">Barberías, consultorios, spas, estética… Activa la Agenda: el asistente agenda por WhatsApp y Konnexa envía los recordatorios. →</p>
          </Link>

          <ManagersNote />
          <form onSubmit={handleSave} className="space-y-6">
            <ManagerFields className="space-y-6">
            {/* General Info */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Store className="w-4 h-4 text-brand-navy" />
                <h3 className="text-[15px] font-semibold text-slate-900">Identidad del Negocio</h3>
              </div>

              <StoreLogo />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Nombre del Negocio / Tienda:
                  </label>
                  <input
                    type="text"
                    value={storeName}
                    placeholder="Ej. Mi Tienda"
                    onChange={(e) => setStoreName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-800 focus:bg-white focus:ring-1 focus:ring-brand-blue"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Moneda Principal de Venta:
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-800 focus:bg-white focus:ring-1 focus:ring-brand-blue"
                  >
                    <option value="COP">Peso Colombiano (COP)</option>
                    <option value="MXN">Peso Mexicano (MXN)</option>
                    <option value="USD">Dólar Estadounidense (USD)</option>
                    <option value="EUR">Euro (EUR)</option>
                    <option value="PEN">Sol Peruano (PEN)</option>
                    <option value="CLP">Peso Chileno (CLP)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Teléfono Oficial de Soporte (WhatsApp):
                  </label>
                  <input
                    type="text"
                    value={supportPhone}
                    placeholder="+57 300 000 0000"
                    onChange={(e) => setSupportPhone(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-800 focus:bg-white focus:ring-1 focus:ring-brand-blue"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Correo Electrónico de Contacto:
                  </label>
                  <input
                    type="email"
                    value={supportEmail}
                    placeholder="soporte@mitienda.com"
                    onChange={(e) => setSupportEmail(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-800 focus:bg-white focus:ring-1 focus:ring-brand-blue"
                  />
                </div>
              </div>
            </div>

            {/* Default COD Policies */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <ShieldCheck className="w-4 h-4 text-brand-blue" />
                <h3 className="text-[15px] font-semibold text-slate-900">Políticas por Defecto para Contraentrega</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Días de Garantía por Defecto:
                  </label>
                  <input
                    type="number"
                    value={defaultGuaranteeDays}
                    onChange={(e) => setDefaultGuaranteeDays(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-800 focus:bg-white focus:ring-1 focus:ring-brand-blue"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Transportadoras Autorizadas en Colombia:
                  </label>
                  <p className="p-2.5 bg-slate-50 rounded-lg text-slate-700 font-medium">
                    Servientrega, Coordinadora, Interrapidísimo, Envía
                  </p>
                </div>
              </div>
            </div>

            </ManagerFields>

            {/* Notices on this phone/computer */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-3">
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-[15px] font-semibold text-slate-900">🔔 Avisos en este celular o computador</h3>
                <p className="text-xs text-slate-500 mt-1">Te llega un aviso llamativo con cada pedido nuevo y cuando un cliente necesita a una persona, aunque Konnexa esté cerrado. Actívalo en cada celular donde quieras recibirlos.</p>
              </div>
              <div className="text-[13px]">
                <PushAlertsRow />
              </div>
            </div>

            <ManagerFields className="space-y-6">
            {/* Meta Pixel */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <span className="w-4 h-4 rounded bg-[#0866FF] text-white text-[9px] font-bold flex items-center justify-center">f</span>
                <h3 className="text-[15px] font-semibold text-slate-900">Píxel de Meta (Facebook / Instagram Ads)</h3>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ID del píxel por defecto</label>
                <input
                  value={metaPixelId}
                  onChange={(e) => setMetaPixelId(e.target.value.replace(/\D/g, ''))}
                  inputMode="numeric"
                  placeholder="Ej. 123456789012345"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-sm text-slate-800 focus:bg-white focus:ring-1 focus:ring-brand-blue"
                />
                <p className="text-xs text-slate-500 mt-1.5">
                  Se aplica a cada landing nueva (puedes cambiarlo por landing en el editor). Lo encuentras en Meta Events Manager → Orígenes de datos → tu píxel.
                </p>
              </div>
              {capiOn !== null && (
                <div className={`rounded-xl px-4 py-3 text-xs leading-relaxed ${capiOn ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-slate-50 text-slate-600 border border-slate-200'}`}>
                  <strong className="block text-[13px] mb-0.5">{capiOn ? 'Conversions API activa' : 'Conversions API desactivada'}</strong>
                  {capiOn
                    ? 'Cada pedido se envía también desde el servidor como Purchase (deduplicado con el píxel), así Meta no pierde compras por bloqueadores o iPhone.'
                    : 'Para activarla, añade la variable META_CAPI_ACCESS_TOKEN (token de Events Manager → Configuración → Conversions API) en Vercel y en tu .env.local.'}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between">
              {savedSuccess ? (
                <span className="text-xs font-bold text-emerald-600 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  ¡Configuración guardada correctamente!
                </span>
              ) : (
                <span className="text-xs text-red-600">{saveError}</span>
              )}

              <button
                type="submit"
                className="px-6 py-2.5 bg-brand-gradient hover:opacity-95 text-white font-bold text-xs rounded-xl transition flex items-center gap-2"
              >
                <Save className="w-4 h-4" />
                <span>Guardar Ajustes</span>
              </button>
            </div>
            </ManagerFields>
          </form>
          <DomainsCard />
          <TeamSettings />
        </main>
      </div>

      <LandingWizardModal
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
      />
    </div>
  );
}
