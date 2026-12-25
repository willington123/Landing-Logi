import { NextRequest } from 'next/server';
import { cloudEnabled, db } from '@/lib/server/db';
import { listTemplates, numberHealth } from '@/lib/server/whatsapp';
import { getWaSettings } from '@/lib/server/wa-store';
import { storedIntegrations, waConfig } from '@/lib/server/integrations';
import { currentOrgId } from '@/lib/server/tenant';
import { getAgenda } from '@/lib/server/agenda';
import { Forbidden, graphGet, requireManager } from '@/lib/server/integrations-api';
import { fail, failFrom, ok } from '@/lib/server/http';
import { APPOINTMENT_PRESET, CONFIRM_PRESET } from '@/lib/wa-templates';
import { readySteps } from '@/lib/wa-ready';

export const dynamic = 'force-dynamic';

const ROW = 'wa_ready'; // settings: { phoneNumberId, paidAt } = "ya agregué la tarjeta", only for that number

// "Deja listo tu WhatsApp": the state of each step after connecting the number.
export async function GET() {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const orgId = await currentOrgId();
    const c = await waConfig();
    if (!c) return ok({ connected: false });
    const d = await db();
    const since = c.source === 'store' ? (await storedIntegrations(orgId)).whatsapp?.connectedAt || null : null;
    const messages = (direction: 'in' | 'out') => {
      const q = d.from('wa_messages').select('status, error').eq('direction', direction);
      return since ? q.gte('created_at', since) : q;
    };
    const [health, inbound, outbound, saved, settings, agenda, templates, account] = await Promise.all([
      numberHealth(),
      messages('in').limit(1),
      messages('out').eq('type', 'template').order('created_at', { ascending: false }).limit(20),
      d.from('settings').select('data').eq('id', ROW).maybeSingle(),
      getWaSettings(),
      getAgenda().catch(() => null),
      listTemplates().then(
        (list) => ({ list, error: undefined }),
        (e: any) => ({ list: [], error: String(e?.message || e) }),
      ),
      c.wabaId ? graphGet(`${c.wabaId}?fields=primary_funding_id`, c.token).catch(() => null) : null,
    ]);
    if (inbound.error) throw new Error(inbound.error.message);
    if (outbound.error) throw new Error(outbound.error.message);
    const ack = saved.data?.data as { phoneNumberId?: string; paidAt?: string } | null;
    const appointments = agenda?.businessType === 'appointments';
    const preset = appointments ? APPOINTMENT_PRESET : CONFIRM_PRESET;
    const chosen = appointments ? agenda!.reminderTemplate : c.confirmTemplate;
    const lang = appointments ? agenda!.templateLang : c.templateLang;
    const presetExists = templates.list.some((t) => t.name === preset.name && ['APPROVED', 'PENDING'].includes(t.status));
    const same = templates.list.filter((t) => t.name === chosen);
    const h = health.ok ? health.health : null;
    const other = h?.canSend === 'BLOCKED' ? h.sendProblems.find((p) => !p.kind) : null;
    const funding = String(account?.primary_funding_id || '');
    const steps = readySteps({
      appointments,
      number: h
        ? { ok: true, status: h.status, name: h.verifiedName, nameStatus: h.nameStatus, blocked: other ? other.text || other.where : null, payment: h.sendProblems.some((p) => p.kind === 'payment') }
        : { ok: false, error: health.ok ? undefined : health.error },
      received: (inbound.data || []).length > 0,
      fundingId: /[1-9]/.test(funding) ? funding : null,
      paidSaid: Boolean(ack?.paidAt && ack.phoneNumberId === c.phoneNumberId),
      sent: (outbound.data || []) as { status: string | null; error: string | null }[],
      needsTemplate: appointments || settings.mode === 'template' || settings.fallbackMinutes > 0,
      template: {
        chosen,
        status: (same.find((t) => t.language === lang) || same[0])?.status || null,
        presetExists,
        // The reminder is chosen in Agenda and the Vercel number's template in Vercel: here only the store's own one.
        canChoose: appointments ? !presetExists : c.source === 'store',
        error: templates.error,
      },
    });
    return ok({
      connected: true,
      steps,
      unverified: Boolean(h?.sendProblems.some((p) => p.kind === 'verification')),
      appointments,
      phone: h?.displayPhone || c.displayPhone,
      wabaId: c.wabaId,
      preset: { name: preset.name, language: preset.language },
    });
  } catch (e) {
    return failFrom(e);
  }
}

// "Ya agregué la tarjeta": Meta doesn't always say whether the account has one.
export async function POST(req: NextRequest) {
  try {
    await requireManager();
    const c = await waConfig();
    if (!c) return fail('Conecta WhatsApp primero.');
    const { paid } = await req.json().catch(() => ({}));
    const { error } = await (await db()).from('settings').upsert({ id: ROW, data: { phoneNumberId: c.phoneNumberId, paidAt: paid ? new Date().toISOString() : null } });
    if (error) throw new Error(error.message);
    return ok();
  } catch (e: any) {
    if (e instanceof Forbidden) return fail(e.message, 403);
    return failFrom(e);
  }
}
