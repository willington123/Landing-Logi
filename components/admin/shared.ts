// What the Usuarios, Comunicados and IA tabs of /admin share.
import { useCallback, useEffect, useState } from 'react';
import type { PlatformUser } from '@/lib/platform-users';

export async function adminCall(url: string, body?: unknown, method = body ? 'POST' : 'GET') {
  const res = await fetch(url, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw Object.assign(new Error(d.error || `No se pudo completar (error ${res.status}).`), { status: res.status });
  return d;
}

export const card = 'bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
export const field = 'text-[13px] bg-white border border-slate-200 rounded-lg px-2.5 outline-none focus:border-brand-navy/40 focus:ring-2 focus:ring-brand-navy/10';

export function usePlatformUsers(onDenied: () => void) {
  const [data, setData] = useState<{ users: PlatformUser[]; emailEnabled: boolean; emailFrom: boolean } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      setData(await adminCall('/api/admin/users'));
    } catch (e: any) {
      if (e.status === 401 || e.status === 403) onDenied();
      else setError(e.message);
    }
    // onDenied only flips a flag in the parent
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, load };
}
