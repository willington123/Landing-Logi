// Appointment reminders (24 h and 2 h before) with "Confirmar cita" / "Cancelar cita", and what happens when the
// customer taps them. Inside WhatsApp's 24 h window the reminder is a free message with buttons; outside it, the
// store's approved reminder template.
import { db, getSettings } from '@/lib/server/db';
import { appointmentLink, canSelfManage, customerCard, getAgenda, getAppointment, isAppointmentsBusiness, listAppointments, patchAppointmentData, remindersCovered, reviewLink, setAppointmentStatus, tellTeam } from '@/lib/server/agenda';
import { insideServiceWindow, sendAppointmentTemplate, sendButtons, sendTemplate, sendText, whatsappEnabled, type InboundMessage, type SendResult } from '@/lib/server/whatsapp';
import { recordOutbound } from '@/lib/server/wa-store';
import { addNote } from '@/lib/server/crm-store';
import { canReview, formatWhen, localParts, type AgendaSettings, type Appointment } from '@/lib/agenda';

const H = 3600000;
const firstName = (n: string) => (n || '').trim().split(/\s+/)[0] || 'hola';

async function lastInbound(phone: string): Promise<string | null> {
  const { data } = await (await db()).from('wa_conversations').select('last_inbound_at').eq('id', phone).maybeSingle();
  return (data as any)?.last_inbound_at || null;
}

function texts(a: AgendaSettings, x: Appointment) {
  const service = a.services.find((s) => s.id === x.serviceId)?.name || 'tu cita';
  const staff = a.staff.find((p) => p.id === x.staffId)?.name;
  const when = formatWhen(x.start, a.timezone);
  const where = [staff && `con ${staff}`, a.address && `en ${a.address}`].filter(Boolean).join(' ') || 'con nosotros';
  return { service, when, where };
}

// Sends one reminder. Free message with buttons inside the 24 h window, template otherwise.
async function remind(a: AgendaSettings, x: Appointment, kind: 'r24' | 'r2'): Promise<SendResult> {
  const t = texts(a, x);
  const name = firstName(x.customerName);
  const inWindow = insideServiceWindow(await lastInbound(x.phone));
  let result: SendResult;
  let body: string;
  const link = canSelfManage(a, x) ? appointmentLink(a, x.id) : '';
  if (inWindow && x.status === 'confirmed' && kind === 'r2') {
    body = `Hola ${name} 👋 Te esperamos ${t.when.split(', ').pop()} para tu cita de ${t.service} ${t.where}.`;
    result = await sendText(x.phone, body);
  } else if (inWindow) {
    body = `Hola ${name} 👋 Te recordamos tu cita de ${t.service} el ${t.when} ${t.where}. ¿Confirmas que asistes?${link ? `\n\nSi necesitas cambiarla: ${link}` : ''}`;
    result = await sendButtons(x.phone, body, [
      { id: `appt_confirm:${x.id}`, title: 'Confirmar cita' },
      { id: `appt_cancel:${x.id}`, title: 'Cancelar cita' },
    ]);
  } else {
    body = `Recordatorio de cita: ${t.service}, ${t.when}, ${t.where}.`;
    result = await sendAppointmentTemplate(x.phone, { name: a.reminderTemplate, lang: a.templateLang }, [name, t.service, t.when, t.where], x.id);
  }
  await recordOutbound({ phone: x.phone, name: x.customerName, type: inWindow ? 'reminder' : 'template', body, result, auto: true }).catch(() => {});
  return result;
}

// The team moved the appointment: tell the customer the new time, with the same buttons as a reminder.
// late: the professional is running behind, and it is still today.
export async function tellMoved(x: Appointment, late = false): Promise<{ ok: boolean; error?: string }> {
  if (!x.phone) return { ok: false, error: 'No dejó su celular.' };
  try {
    if (!(await whatsappEnabled())) return { ok: false, error: 'WhatsApp no está conectado.' };
    const a = await getAgenda();
    const t = texts(a, x);
    const name = firstName(x.customerName);
    const inWindow = insideServiceWindow(await lastInbound(x.phone));
    const link = canSelfManage(a, x) ? appointmentLink(a, x.id) : '';
    const body = inWindow
      ? late
        ? `Hola ${name} 👋 Hoy vamos con un poco de retraso. Tu cita de ${t.service} queda a las ${t.when.split(', ').pop()} ${t.where}. ¿Te queda bien?${link ? `\n\nSi necesitas cambiarla: ${link}` : ''}`
        : `Hola ${name} 👋 Movimos tu cita de ${t.service}: ahora es el ${t.when} ${t.where}. ¿Confirmas que asistes?${link ? `\n\nSi necesitas cambiarla: ${link}` : ''}`
      : `Recordatorio de cita: ${t.service}, ${t.when}, ${t.where}.`;
    const result = inWindow
      ? await sendButtons(x.phone, body, [
          { id: `appt_confirm:${x.id}`, title: 'Confirmar cita' },
          { id: `appt_cancel:${x.id}`, title: 'Cancelar cita' },
        ])
      : await sendAppointmentTemplate(x.phone, { name: a.reminderTemplate, lang: a.templateLang }, [name, t.service, t.when, t.where], x.id);
    await recordOutbound({ phone: x.phone, name: x.customerName, type: inWindow ? 'reminder' : 'template', body, result, auto: true }).catch(() => {});
    if (result.ok) await patchAppointmentData(x.id, { reminders: remindersCovered(x.start) }).catch(() => {});
    return result.ok ? { ok: true } : { ok: false, error: result.error || 'WhatsApp no aceptó el mensaje.' };
  } catch (e: any) {
    console.error('Aviso de cita movida', e);
    return { ok: false, error: 'No se pudo enviar.' };
  }
}

// The appointment just attended completed the card: tell the customer, once and only as a free message. Never throws.
export async function tellReward(x: Appointment) {
  try {
    const a = await getAgenda();
    if (!a.loyalty.tell || x.reward) return;
    const card = await customerCard(a, x.phone);
    if (!card?.available || card.visits) return;
    const { data } = await (await db()).from('appointments').select('data').eq('id', x.id).maybeSingle();
    if ((data?.data as any)?.rewardTold || !(await whatsappEnabled()) || !insideServiceWindow(await lastInbound(x.phone))) return;
    const body = `Hola ${firstName(x.customerName)} 🎁 Completaste ${card.every} visitas y ganaste: ${card.reward}. Úsalo en tu próxima cita, solo dinos al llegar.`;
    const result = await sendText(x.phone, body);
    await recordOutbound({ phone: x.phone, name: x.customerName, type: 'text', body, result, auto: true }).catch(() => {});
    if (result.ok) await patchAppointmentData(x.id, { rewardTold: new Date().toISOString() });
  } catch (e) {
    console.error('Aviso de bono', e);
  }
}

// "¿Cómo te fue?" after an attended appointment. Only as a free message inside the 24 h window: outside it Meta charges for a
// marketing template, so the store gets the link to send it by hand.
export async function askReview(x: Appointment): Promise<{ ok: boolean; error?: string; link: string }> {
  const a = await getAgenda();
  const link = reviewLink(a, x.id);
  if (!x.phone) return { ok: false, link: '', error: 'No dejó su celular.' };
  if (!link) return { ok: false, link: '', error: 'Publica primero tu página de reservas.' };
  if (!canReview(x)) return { ok: false, link: '', error: 'Ya pasó mucho tiempo desde esta cita.' };
  try {
    if (!(await whatsappEnabled())) return { ok: false, link, error: 'WhatsApp no está conectado.' };
    if (!insideServiceWindow(await lastInbound(x.phone))) return { ok: false, link, error: 'No te ha escrito en las últimas 24 horas.' };
    const store = a.bookingTitle || (await getSettings<{ storeName?: string }>().catch(() => null))?.storeName?.trim() || '';
    const body = `Hola ${firstName(x.customerName)} 👋 Gracias por venir${store ? ` a ${store}` : ''}. ¿Cómo te fue con tu cita de ${texts(a, x).service}? Cuéntanos aquí, toma menos de un minuto: ${link}`;
    const result = await sendText(x.phone, body);
    await recordOutbound({ phone: x.phone, name: x.customerName, type: 'text', body, result, auto: true }).catch(() => {});
    if (result.ok) await patchAppointmentData(x.id, { reviewAsked: new Date().toISOString() }).catch(() => {});
    return result.ok ? { ok: true, link } : { ok: false, link, error: result.error || 'WhatsApp no aceptó el mensaje.' };
  } catch (e) {
    console.error('Pedir opinión', e);
    return { ok: false, link, error: 'No se pudo enviar.' };
  }
}

export async function processAppointmentReminders(now = new Date(), deadline = Date.now() + 40000): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  if (!(await isAppointmentsBusiness()) || !(await whatsappEnabled())) return out;
  const a = await getAgenda();
  if (!a.reminder24h && !a.reminder2h) return out;
  const list = (await listAppointments(now.toISOString(), new Date(now.getTime() + 25 * H).toISOString())).filter(
    (x) => (x.status === 'pending' || x.status === 'confirmed') && x.phone,
  );
  for (const x of list) {
    if (Date.now() > deadline) break;
    const left = new Date(x.start).getTime() - now.getTime();
    const age = x.createdAt ? now.getTime() - new Date(x.createdAt).getTime() : Infinity;
    const rem = x.reminders || {};
    let kind: 'r24' | 'r2' | null = null;
    // A reminder right after booking is noise: skip it if the appointment was made shortly before.
    if (a.reminder2h && !rem.r2 && left <= 2 * H && left > 15 * 60000) kind = age > 2 * H ? 'r2' : null;
    else if (a.reminder24h && !rem.r24 && left <= 24 * H && left > 3 * H) kind = age > 6 * H ? 'r24' : null;
    if (!kind) continue;
    // Mark it first, so an overlapping run never sends it twice.
    await patchAppointmentData(x.id, { reminders: { ...rem, [kind]: now.toISOString() } });
    const r = await remind(a, x, kind).catch((e) => ({ ok: false, error: String(e?.message || e) }) as SendResult);
    if (r.ok) out.sent++;
    else {
      out.failed++;
      await patchAppointmentData(x.id, { reminders: { ...rem, [kind]: now.toISOString() }, reminderError: r.error || 'no se pudo enviar' });
    }
  }
  return out;
}

// The customer tapped "Confirmar cita" or "Cancelar cita".
export async function appointmentButton(m: InboundMessage & { appt: NonNullable<InboundMessage['appt']> }) {
  const x = await getAppointment(m.appt.id);
  const say = async (text: string) => recordOutbound({ phone: m.from, type: 'text', body: text, result: await sendText(m.from, text) });
  if (!x || x.phone !== m.from || (x.status !== 'pending' && x.status !== 'confirmed')) {
    await say('Esa cita ya no está activa. Si quieres agendar otra, escríbenos por aquí.');
    return;
  }
  const a = await getAgenda();
  const t = texts(a, x);
  if (m.appt.action === 'confirm') {
    await setAppointmentStatus(x.id, 'confirmed');
    await say(`¡Listo, ${firstName(x.customerName)}! Tu cita de ${t.service} quedó confirmada para el ${t.when}. Te esperamos ✅`);
    await addNote(m.from, `✅ El cliente confirmó su cita de ${t.service} (${t.when}).`).catch(() => {});
  } else {
    await setAppointmentStatus(x.id, 'cancelled');
    await tellTeam('❌ Cita cancelada', x, a);
    await say(`Listo, ${firstName(x.customerName)}. Cancelamos tu cita de ${t.service} del ${t.when}. Si quieres, te ayudamos a buscar otro horario: escríbenos por aquí.`);
    await addNote(m.from, `❌ El cliente canceló su cita de ${t.service} (${t.when}).`).catch(() => {});
  }
}


// ---------- "vuelve pronto" ----------

const DAY = 24 * H;

// "4 semanas", "2 meses", "10 días"
function since(days: number) {
  if (days >= 56) return `${Math.round(days / 30)} meses`;
  if (days >= 14) return `${Math.round(days / 7)} semanas`;
  return `${days} días`;
}

// Customers who attended, whose service's "vuelve cada X días" has come, and who have no upcoming appointment.
// Once per attended appointment; at most two weeks late (older ones are left alone); daytime only.
export async function processComeBack(now = new Date(), deadline = Date.now() + 40000): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  if (!(await isAppointmentsBusiness()) || !(await whatsappEnabled())) return out;
  const a = await getAgenda();
  if (!a.comeBackEnabled) return out;
  const due = a.services.filter((s) => (s.returnAfterDays || 0) > 0);
  if (!due.length) return out;
  const hhmm = localParts(now, a.timezone).hhmm;
  if (hhmm < '09:00' || hhmm >= '19:00') return out;
  const longest = Math.max(...due.map((s) => s.returnAfterDays || 0));
  const past = await listAppointments(new Date(now.getTime() - (longest + 15) * DAY).toISOString(), now.toISOString());
  const upcoming = await listAppointments(now.toISOString(), new Date(now.getTime() + 400 * DAY).toISOString());
  const busyPhones = new Set(upcoming.filter((x) => x.status === 'pending' || x.status === 'confirmed').map((x) => x.phone));
  // The latest attended appointment of each customer.
  const latest = new Map<string, Appointment & { data?: any }>();
  for (const x of past) if (x.status === 'completed' && x.phone && (!latest.has(x.phone) || latest.get(x.phone)!.start < x.start)) latest.set(x.phone, x);
  const storeName = (await getSettings<{ storeName?: string }>().catch(() => null))?.storeName?.trim() || 'nuestro negocio';
  let sentHere = 0;
  for (const x of Array.from(latest.values())) {
    if (Date.now() > deadline || sentHere >= 20) break;
    if (busyPhones.has(x.phone)) continue;
    const service = a.services.find((s) => s.id === x.serviceId);
    const days = service?.returnAfterDays || 0;
    if (!days) continue;
    const late = now.getTime() - (new Date(x.start).getTime() + days * DAY);
    if (late < 0 || late > 14 * DAY) continue;
    const { data: row } = await (await db()).from('appointments').select('data').eq('id', x.id).maybeSingle();
    if ((row?.data as any)?.comeBack) continue;
    await patchAppointmentData(x.id, { comeBack: { at: now.toISOString() } });
    const body = `Hola ${firstName(x.customerName)} 👋 Ya pasaron ${since(days)} desde tu última cita de ${service!.name} en ${storeName}. ¿Te agendamos la próxima?`;
    const result = await sendTemplate(x.phone, { name: a.comeBackTemplate, lang: a.templateLang }, [firstName(x.customerName), since(days), service!.name, storeName]).catch(
      (e) => ({ ok: false, error: String(e?.message || e) }) as SendResult,
    );
    await recordOutbound({ phone: x.phone, name: x.customerName, type: 'template', body, result, auto: true }).catch(() => {});
    await patchAppointmentData(x.id, { comeBack: { at: now.toISOString(), ok: result.ok, error: result.error || null } });
    sentHere++;
    if (result.ok) out.sent++;
    else out.failed++;
  }
  return out;
}
