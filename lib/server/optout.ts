// "No molestar": customers who asked not to get mass sends (settings → bc_optout). They still get the messages about
// their own orders. Added when they ask for it in the chat, when WhatsApp says they stopped marketing, or by hand.
import { db } from '@/lib/server/db';
import { asksToStop } from '@/lib/broadcast';
import type { InboundMessage } from '@/lib/server/whatsapp';

const ROW = 'bc_optout';
export interface OptOut {
  at: string;
  why: 'chat' | 'meta' | 'manual';
  name?: string | null;
}
interface Saved {
  rev: number;
  phones: Record<string, OptOut>;
}

async function read(): Promise<Saved | null> {
  const { data, error } = await (await db()).from('settings').select('data').eq('id', ROW).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.data as Saved) || null;
}
export const optedOut = async () => (await read())?.phones || {};

// Two customers may ask at the same moment: the second write starts again from what the first one left.
async function change(fn: (phones: Record<string, OptOut>) => boolean): Promise<boolean> {
  for (let i = 0; i < 8; i++) {
    const cur = await read();
    const phones = { ...(cur?.phones || {}) };
    if (!fn(phones)) return false;
    const next: Saved = { rev: (cur?.rev || 0) + 1, phones };
    const d = await db();
    if (!cur) {
      const { error } = await d.from('settings').insert({ id: ROW, data: next });
      if (!error) return true;
      if ((error as { code?: string }).code !== '23505') throw new Error(error.message);
      continue;
    }
    const { data, error } = await d.from('settings').update({ data: next }).eq('id', ROW).eq('data->>rev', String(cur.rev)).select('id');
    if (error) throw new Error(error.message);
    if (data?.length) return true;
  }
  throw new Error('No se pudo guardar la lista. Intenta de nuevo.');
}
// true = it wasn't in the list.
export const addOptOut = (phone: string, why: OptOut['why'], name?: string | null) =>
  change((all) => {
    if (all[phone]) return false;
    all[phone] = { at: new Date().toISOString(), why, ...(name ? { name } : {}) };
    return true;
  });
export const removeOptOut = (phone: string) =>
  change((all) => {
    if (!all[phone]) return false;
    delete all[phone];
    return true;
  });

export async function noteOptOut(m: InboundMessage) {
  if (!/^\d+$/.test(m.from) || !asksToStop(m.text)) return;
  if (await addOptOut(m.from, 'chat', m.profileName))
    await (await import('@/lib/server/crm-store')).addNote(m.from, '🔕 Pidió no recibir más mensajes: queda fuera de los envíos masivos. Los avisos de sus pedidos le siguen llegando.');
}
