'use client';

// Inicio: products that ran out or are about to. Nothing when the store doesn't keep inventory or has plenty.
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { StockRow } from '@/lib/inventory';

export default function LowStock() {
  const [rows, setRows] = useState<StockRow[]>([]);
  useEffect(() => {
    fetch('/api/inventory', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setRows(d.success ? (d.items as StockRow[]).filter((r) => r.state !== 'ok').sort((a, b) => a.available - b.available) : []))
      .catch(() => {});
  }, []);
  if (!rows.length) return null;
  return (
    <Link href="/inventario" className="block rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 hover:border-amber-300">
      <b>Inventario:</b>{' '}
      {rows
        .slice(0, 3)
        .map((r) => (r.state === 'out' ? `${r.name} se agotó` : `${r.available === 1 ? 'queda' : 'quedan'} ${r.available} de ${r.name}`))
        .join('; ')}
      {rows.length > 3 ? ` y ${rows.length - 3} más` : ''}. <span className="font-semibold underline">Ver inventario</span>
    </Link>
  );
}
