import { NextRequest } from 'next/server';
import { requireManager } from '@/lib/server/integrations-api';
import { BroadcastError } from '@/lib/server/broadcasts';
import { chosenTemplate } from '@/lib/server/broadcast-input';
import { sendTemplate } from '@/lib/server/whatsapp';
import { recordOutbound } from '@/lib/server/wa-store';
import { cleanCell, fillBody, rowVars } from '@/lib/broadcast';
import { normalizePhone } from '@/lib/phone';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// Sends the message to one phone (the store's own) with the data of a customer of the list. Body: { template, vars, image, row, phone }
export async function POST(req: NextRequest) {
  try {
    await requireManager('hacer envíos masivos');
    const b = await req.json().catch(() => ({}));
    const phone = normalizePhone(String(b.phone || ''));
    if (phone.length < 10 || phone.length > 15) return fail('Escribe un celular válido para la prueba.');
    const { t, vars, image } = await chosenTemplate(b);
    const values = rowVars({ vars }, { name: cleanCell(b.row?.name), cols: (Array.isArray(b.row?.cols) ? b.row.cols : []).map(cleanCell) });
    const result = await sendTemplate(phone, { name: t.name, lang: t.lang }, values, image);
    if (!result.ok) return fail(result.error || 'WhatsApp no aceptó el mensaje.');
    await recordOutbound({ phone, type: 'template', body: `${image ? '📷 ' : ''}${fillBody(t.body, values)}`, result, auto: true, payload: { test: true, ...(image ? { type: 'image', image: { link: image } } : {}) } }).catch(() => {});
    return ok({ phone });
  } catch (e) {
    return e instanceof BroadcastError ? fail(e.message) : failFrom(e);
  }
}
