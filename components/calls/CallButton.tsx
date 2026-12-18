'use client';

// "Llamar": the team member calls the customer from their own phone and SIM (free, it's a normal call). On a phone
// it opens the dialer; on a computer, the phone linked to it (Windows «Enlace Móvil», Mac with iPhone) — or the
// number can be copied. Then Konnexa asks how it went and notes it in the customer's chat.
import React, { useState } from 'react';
import { Check, Copy, Phone, X } from 'lucide-react';

const OUTCOMES: { id: string; label: string }[] = [
  { id: 'answered', label: 'Contestó' },
  { id: 'no_answer', label: 'No contestó' },
  { id: 'busy', label: 'Ocupado / colgó' },
  { id: 'wrong', label: 'Número equivocado' },
];

// "+57 300 123 4567" for Colombian numbers; the rest as +digits.
const pretty = (d: string) => (d.length === 12 && d.startsWith('57') ? `+57 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : `+${d}`);

export default function CallButton({
  phone,
  name,
  headers,
  className,
  label = 'Llamar',
}: {
  phone: string; // country code + number, digits only
  name?: string | null;
  headers?: Record<string, string>;
  className?: string;
  label?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 8) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`+${digits}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const note = async (outcome: string, text: string) => {
    setSaving(outcome);
    setError('');
    try {
      const res = await fetch('/api/calls/note', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(headers || {}) },
        body: JSON.stringify({ to: digits, outcome }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      setDone(text);
      setTimeout(() => setOpen(false), 1500);
    } catch (e: any) {
      setError(e?.message || 'No se pudo anotar.');
    } finally {
      setSaving(null);
    }
  };

  return (
    <>
      <a
        href={`tel:+${digits}`}
        onClick={() => {
          setOpen(true);
          setDone('');
          setError('');
        }}
        title={`Llamar a ${pretty(digits)} desde tu celular`}
        className={className || 'h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:border-slate-300 inline-flex items-center gap-1.5'}
      >
        <Phone className="w-4 h-4" />
        {label}
      </a>

      {open && (
        <div role="status" className="fixed z-[60] top-4 left-1/2 -translate-x-1/2 w-[min(calc(100vw-2rem),400px)] rounded-2xl bg-slate-900 text-white shadow-2xl p-4">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center shrink-0">
              <Phone className="w-5 h-5" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate">{name || pretty(digits)}</p>
              <p className="text-[12px] text-slate-300">
                Llamando desde tu celular a <b className="text-white">{pretty(digits)}</b>. Si no se abrió la llamada,{' '}
                <button type="button" onClick={copy} className="inline-flex items-center gap-1 font-semibold text-sky-300 hover:underline">
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copied ? 'copiado' : 'copia el número'}
                </button>
                .
              </p>
            </div>
            <button type="button" aria-label="Cerrar" onClick={() => setOpen(false)} className="text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          {done ? (
            <p className="mt-3 text-[13px] text-emerald-300 flex items-center gap-1.5">
              <Check className="w-4 h-4" /> Anotado en el chat: {done.toLowerCase()}.
            </p>
          ) : (
            <>
              <p className="mt-3 text-[12px] text-slate-400">Al colgar, ¿cómo te fue? Queda en las notas del chat.</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {OUTCOMES.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => note(o.id, o.label)}
                    disabled={saving !== null}
                    className="h-9 rounded-xl bg-slate-700 hover:bg-slate-600 text-[13px] font-semibold disabled:opacity-50"
                  >
                    {saving === o.id ? '…' : o.label}
                  </button>
                ))}
              </div>
            </>
          )}
          {error && <p className="mt-2 text-[12px] text-red-300">{error}</p>}
        </div>
      )}
    </>
  );
}
