'use client';

// Search Pregona's Excel (one entry per warehouse item) and pick a product.
import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { groupByStock, plainText, sizeLabel, type PregonaCatProduct } from '@/lib/pregona-catalog';

export interface PickedLink {
  storeId: number;
  storeName: string;
  productId: number;
  name: string;
  size?: string | null;
}
interface Catalog {
  stores: { id: number; name: string; client: string; api: boolean }[];
  products: PregonaCatProduct[];
}

export default function PregonaPicker({ catalog, initial = '', disabled, onPick }: { catalog: Catalog; initial?: string; disabled?: boolean; onPick: (l: PickedLink) => void }) {
  const [q, setQ] = useState(initial);
  const stores = useMemo(() => new Map(catalog.stores.map((s) => [s.id, s])), [catalog]);
  const groups = useMemo(() => groupByStock(catalog.products), [catalog]);
  const results = useMemo(() => {
    const ws = plainText(q).split(' ').filter(Boolean);
    if (!ws.length) return [];
    return groups.filter((g) => ws.every((w) => plainText(`${g.name} ${g.aka.join(' ')} ${g.size} ${g.ids.join(' ')} ${g.stockId} ${stores.get(g.storeId)?.name || ''} ${stores.get(g.storeId)?.client || ''}`).includes(w))).slice(0, 30);
  }, [groups, q, stores]);
  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca por producto, tienda o ID" className="w-full h-9 rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-[13px]" />
      </div>
      {q.trim() && !results.length && <p className="text-[12px] text-slate-500">No hay productos con esas palabras en el Excel. Prueba con una sola palabra.</p>}
      <div className="max-h-64 overflow-y-auto space-y-1">
        {results.map((g) => {
          const s = stores.get(g.storeId);
          const off = s ? !s.api : false;
          return (
            <button
              key={`${g.storeId}-${g.id}`}
              type="button"
              disabled={disabled || off}
              onClick={() => onPick({ storeId: g.storeId, storeName: s?.name || '', productId: g.id, name: g.name, size: g.size || null })}
              className="w-full text-left rounded-lg bg-white border border-slate-200 hover:border-slate-400 p-2 text-[12.5px] disabled:opacity-50 disabled:hover:border-slate-200"
            >
              <b>{g.name}</b>
              {sizeLabel(g.size) && <span className="text-slate-600"> · {sizeLabel(g.size)}</span>}
              <span className="block text-slate-500">
                {s?.name || `Tienda ${g.storeId}`}
                {s?.client ? ` (${s.client})` : ''} · ID Pregona {g.id}
                {off && <span className="text-red-600"> · esta tienda aún no recibe ventas por API</span>}
              </span>
              {g.aka.length > 0 && <span className="block text-[11.5px] text-slate-500">Mismo producto en bodega: {g.aka.slice(0, 4).join(', ')}{g.aka.length > 4 ? '…' : ''}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
