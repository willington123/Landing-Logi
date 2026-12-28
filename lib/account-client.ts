'use client';

// The signed-in account (one request per page load, shared by the menu and the plan banner).
export interface AccountInfo {
  user: { id: string; email: string; name: string | null } | null;
  org: { id: string; name: string; role: string; logo?: string | null } | null;
  orgs: { id: string; name: string; role: string; logo?: string | null }[];
  platformAdmin?: boolean;
  businessType?: 'store' | 'appointments';
  plan?: {
    id: string;
    name: string;
    status: string;
    effective: string;
    daysLeft: number | null;
    panelLocked: boolean;
    landingsOff: boolean;
    kind: 'store' | 'agenda';
    noSales: boolean; // an agenda plan: no landings, orders, inventory or shipping
    staff: number | null; // how many active professionals it allows
    accessEndsAt: string | null;
  } | null;
}

let pending: Promise<{ status: number; data: AccountInfo | null }> | null = null;

export function fetchAccount(fresh = false) {
  if (!pending || fresh) {
    pending = fetch('/api/account', { cache: 'no-store' })
      .then(async (r) => ({ status: r.status, data: r.ok ? ((await r.json()) as AccountInfo) : null }))
      .catch(() => ({ status: 0, data: null }));
  }
  return pending;
}
