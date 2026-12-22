'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import BillingBanner from '@/components/billing/BillingBanner';
import AiCreditBar from '@/components/automations/AiCredit';
import { Menu, Globe } from 'lucide-react';
import { SIDEBAR_TOGGLE_EVENT } from './Sidebar';
import { logiStore } from '@/lib/store';
import { CLOUD_SYNC_EVENT } from '@/lib/cloud';
import { fetchAccount } from '@/lib/account-client';
import GlobalSearch from '@/components/layout/GlobalSearch';
import StoreAvatar, { STORE_LOGO_EVENT } from '@/components/layout/StoreAvatar';

interface HeaderProps {
  onOpenWizard?: () => void;
  title?: string;
}

export default function Header({ title }: HeaderProps) {
  const [currency, setCurrency] = useState('');
  const [store, setStore] = useState<{ id: string; name: string; logo?: string | null } | null>(null);
  // On phones the header shows which store you are in.
  useEffect(() => {
    const load = (fresh = false) => fetchAccount(fresh).then((r: any) => r.data?.org && setStore(r.data.org));
    load();
    const again = () => load(true);
    window.addEventListener(STORE_LOGO_EVENT, again);
    return () => window.removeEventListener(STORE_LOGO_EVENT, again);
  }, []);

  useEffect(() => {
    const read = () => setCurrency(logiStore.getStoreSettings().currency || 'COP');
    read();
    window.addEventListener(CLOUD_SYNC_EVENT, read);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, read);
  }, []);

  return (
    <>
    <header className="kx-appheader h-16 sticky top-0 z-20 bg-slate-50/80 backdrop-blur-md border-b border-slate-200/70 flex items-center gap-3 px-4 sm:px-6 lg:px-8">
      <button
        onClick={() => window.dispatchEvent(new Event(SIDEBAR_TOGGLE_EVENT))}
        className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-200/60"
        aria-label="Abrir menú"
      >
        <Menu className="w-5 h-5" />
      </button>
      {store ? (
        <span className="lg:hidden" title={store.name}>
          <StoreAvatar name={store.name} logo={store.logo} id={store.id} className="w-7 h-7 rounded-md text-xs" />
        </span>
      ) : (
        <img src="/brand/konnexa-icon.png" alt="" className="lg:hidden w-7 h-7 rounded-md" />
      )}

      <h1 className="text-[17px] font-semibold text-slate-900 tracking-tight truncate">{title || 'Inicio'}</h1>

      <div className="ml-auto flex items-center gap-2">
        <GlobalSearch />
        {currency && (
          <Link
            href="/settings"
            title="Moneda de la tienda (cámbiala en Configuración)"
            className="flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-slate-200 text-[13px] font-medium text-slate-700 hover:border-slate-300 transition"
          >
            <Globe className="w-4 h-4 text-slate-400" />
            {currency}
          </Link>
        )}
      </div>
    </header>
    <BillingBanner />
    <AiCreditBar />
    </>
  );
}
