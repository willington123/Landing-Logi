import { NextRequest } from 'next/server';
import { currentOrgId } from '@/lib/server/tenant';
import { requireManager } from '@/lib/server/integrations-api';
import { BroadcastError, createBroadcast, listBroadcasts, startBroadcast, templateOptions } from '@/lib/server/broadcasts';
import { chosenTemplate } from '@/lib/server/broadcast-input';
import { MAX_ROWS, cleanCell, parseList, type BroadcastRow } from '@/lib/broadcast';
import { normalizePhone } from '@/lib/phone';
import { whoIsIt } from '@/lib/server/who';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 300; // the send goes on after the answer

// Envíos masivos: the store's sends (summary) and its approved templates.
export async function GET() {
  try {
    await currentOrgId();
    const [list, templates] = await Promise.all([
      listBroadcasts(),
      templateOptions().then(
        (t) => ({ items: t, error: null as string | null }),
        (e) => ({ items: [], error: String(e?.message || e) }),
      ),
    ]);
    return ok({
      broadcasts: list,
      templates: templates.items,
      templatesError: templates.error,
    });
  } catch (e) {
    return failFrom(e);
  }
}

// New send. when: 'draft' (nothing goes out yet), 'now' or the date and time (ISO). Body: { when, respectHours, name, template: { name, lang }, vars: VarSource[], image?, columns + rows (reviewed in the panel) or list (pasted text) }
export async function POST(req: NextRequest) {
  try {
    await requireManager('hacer envíos masivos');
    const b = await req.json().catch(() => ({}));
    const { t, vars, image } = await chosenTemplate(b);
    // The rows the store reviewed in the panel (from a file or a pasted list), or a pasted list as text.
    let parsed: { columns: string[]; rows: BroadcastRow[]; invalid: number; duplicates: number };
    if (Array.isArray(b.rows)) {
      const columns = (Array.isArray(b.columns) ? b.columns : []).slice(0, 12).map((c: unknown) => cleanCell(c).slice(0, 40));
      const seen = new Set<string>();
      const rows: BroadcastRow[] = [];
      let invalid = 0;
      let duplicates = 0;
      for (const r of b.rows.slice(0, MAX_ROWS)) {
        const phone = normalizePhone(String(r?.phone || ''));
        if (phone.length < 10 || phone.length > 15) {
          invalid++;
          continue;
        }
        if (seen.has(phone)) {
          duplicates++;
          continue;
        }
        seen.add(phone);
        rows.push({ phone, name: cleanCell(r?.name).slice(0, 80), cols: columns.map((_: string, j: number) => cleanCell(Array.isArray(r?.cols) ? r.cols[j] : '')), status: 'pending' });
      }
      parsed = { columns, rows, invalid, duplicates };
    } else parsed = parseList(String(b.list || ''));
    if (!parsed.rows.length) return fail('No hay clientes con celular en la lista.');
    const when = String(b.when || 'draft');
    if (when !== 'draft' && when !== 'now' && !Number.isFinite(Date.parse(when))) return fail('La fecha no es válida.');
    const created = await createBroadcast({ name: String(b.name || ''), template: t, vars, image, columns: parsed.columns, rows: parsed.rows, respectHours: b.respectHours !== false }, (await whoIsIt())?.name || null);
    // Created even if it can't start (WhatsApp down…): the panel opens it and shows why.
    const notStarted = when === 'draft' ? null : await startBroadcast(created.id, when === 'now' ? null : when).then(() => null, (e) => String(e?.message || e));
    return ok({ broadcast: { id: created.id }, notStarted, invalid: parsed.invalid, duplicates: parsed.duplicates });
  } catch (e) {
    return e instanceof BroadcastError ? fail(e.message) : failFrom(e);
  }
}
