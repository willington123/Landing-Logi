'use client';

// Store settings that only the owner and admins change. The server is what refuses (requireManager); this keeps
// the team from filling in something that won't be saved.
import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { fetchAccount, type AccountInfo } from '@/lib/account-client';

const manages = (role?: string | null) => role === 'owner' || role === 'admin';

// can(orgId): does this person manage that store? (no id = the current one). While the account loads: false.
// Without accounts (local demo) there are no roles: everything is allowed.
export function useManager(): { ready: boolean; can: (orgId?: string | null) => boolean } {
  const [state, setState] = useState<{ ready: boolean; account: AccountInfo | null }>({ ready: false, account: null });
  useEffect(() => {
    let on = true;
    fetchAccount().then((r) => on && setState({ ready: true, account: r.data }));
    return () => {
      on = false;
    };
  }, []);
  const { ready, account } = state;
  return {
    ready,
    can: (orgId) => {
      if (!ready) return false;
      if (!account?.org) return true;
      if (!orgId || orgId === account.org.id) return manages(account.org.role);
      return manages(account.orgs?.find((o) => o.id === orgId)?.role);
    },
  };
}

// Fields inside are read-only for the team.
export function ManagerFields({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const { ready, can } = useManager();
  return (
    <fieldset disabled={ready && !can()} className={`min-w-0 disabled:opacity-60 ${className}`}>
      {children}
    </fieldset>
  );
}

export function ManagersNote({ className = '' }: { className?: string }) {
  const { ready, can } = useManager();
  if (!ready || can()) return null;
  return (
    <p className={`flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] text-slate-600 ${className}`}>
      <Lock className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" /> Solo el dueño o un administrador pueden cambiar esto. Tú puedes verlo.
    </p>
  );
}
