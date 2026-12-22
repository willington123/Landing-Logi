'use client';

// Pedidos on a phone: search, filters, new order and the rest of the actions in one row, so the orders show right away.
import React, { useEffect, useState } from 'react';
import { Download, KanbanSquare, List, MoreHorizontal, Plus, Search, SlidersHorizontal, Truck } from 'lucide-react';

const square = 'relative w-10 h-10 shrink-0 rounded-lg border inline-flex items-center justify-center transition';

export default function PhoneOrdersBar({
  search,
  onSearch,
  filterCount,
  filtersOpen,
  onToggleFilters,
  onNew,
  view,
  onView,
  onExcel,
  excelDisabled,
  excelHint,
  onDropi,
}: {
  search: string;
  onSearch: (q: string) => void;
  filterCount: number;
  filtersOpen: boolean;
  onToggleFilters: () => void;
  onNew: () => void;
  view: 'list' | 'board';
  onView: (v: 'list' | 'board') => void;
  onExcel: () => void;
  excelDisabled: boolean;
  excelHint?: string;
  onDropi: () => void;
}) {
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [menu]);
  const run = (f: () => void) => () => {
    setMenu(false);
    f();
  };
  const item = 'w-full min-h-[44px] px-3 rounded-lg text-left text-sm text-slate-700 active:bg-slate-100 inline-flex items-center gap-2.5 disabled:opacity-40';

  return (
    <div className="md:hidden flex items-center gap-2">
      <label className="relative flex-1 min-w-0">
        <span className="sr-only">Buscar por pedido, cliente, teléfono o guía</span>
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        {/* 16 px text: with less, iPhones zoom the page in when typing. */}
        <input
          type="search"
          placeholder="Buscar pedido"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          className="w-full h-10 text-base bg-white border border-slate-200 rounded-lg pl-9 pr-2 text-slate-700 outline-none focus:border-brand-navy/40 focus:ring-4 focus:ring-brand-navy/10"
        />
      </label>
      <button
        type="button"
        onClick={onToggleFilters}
        aria-expanded={filtersOpen}
        aria-label={filterCount ? `Filtros (${filterCount} activos)` : 'Filtros'}
        className={`${square} ${filtersOpen || filterCount ? 'border-brand-navy/40 bg-brand-navy/[0.06] text-brand-navy' : 'border-slate-200 bg-white text-slate-600'}`}
      >
        <SlidersHorizontal className="w-[18px] h-[18px]" />
        {filterCount > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-navy text-white text-[11px] font-semibold leading-[18px] text-center">{filterCount}</span>}
      </button>
      <button type="button" onClick={onNew} aria-label="Nuevo pedido" className={`${square} border-slate-900 bg-slate-900 text-white`}>
        <Plus className="w-5 h-5" />
      </button>
      <div className="relative">
        <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="Más opciones" className={`${square} border-slate-200 bg-white text-slate-600`}>
          <MoreHorizontal className="w-5 h-5" />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
            <div className="absolute right-0 top-12 z-40 w-60 p-1.5 rounded-xl bg-white border border-slate-200 shadow-xl">
              <button type="button" className={item} onClick={run(() => onView(view === 'list' ? 'board' : 'list'))}>
                {view === 'list' ? <KanbanSquare className="w-4 h-4 text-slate-400" /> : <List className="w-4 h-4 text-slate-400" />}
                {view === 'list' ? 'Ver como tablero' : 'Ver como lista'}
              </button>
              <button type="button" className={item} onClick={run(onExcel)} disabled={excelDisabled}>
                <Download className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  Descargar Excel
                  {excelHint && <span className="block text-xs text-slate-500">{excelHint}</span>}
                </span>
              </button>
              <button type="button" className={item} onClick={run(onDropi)}>
                <Truck className="w-4 h-4 text-slate-400" /> Para Dropi
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
