// WhatsApp business flows: order confirmation and customer replies.
import { isUnreadable } from '@/lib/wa-unreadable';
import { appointmentButton } from '@/lib/server/agenda-reminders';
import { db, patchOrderData, updateOrderStatus } from '@/lib/server/db';
import { normalizePhone } from '@/lib/server/meta-capi';
import { asksConfirmation, confirmTemplateEnabled, confirmText, formatMoney, isPlainYes, sendConfirmTemplate, sendMedia, sendText, type InboundMessage } from '@/lib/server/whatsapp';
import { dueWaFallbackOrders, findOrderByNumber, findPendingOrder, linkConversationOrder, listMessages, recordInbound, recordOutbound, takeWaFallback } from '@/lib/server/wa-store';
import { eachUntil } from '@/lib/server/parallel';
import { ordersOfPhone } from '@/lib/server/orders-by-phone';
import { getLandingInfo } from '@/lib/server/voice-store';
import { autoSentRecently, getAutoSettings, noteAutoSent } from '@/lib/server/crm-store';
import { fillQuickReply, isWorkingTime, matchRule } from '@/lib/crm';
import { botTakesMessage } from '@/lib/server/bot-inbound';
import type { OrderItem } from '@/lib/types';

// "ana ruiz" → "Ana" (customers often type their name in lowercase).
const firstName = (name: string) => ((name || '').trim().split(/\s+/)[0] || 'cliente').replace(/^./, (c) => c.toLocaleUpperCase('es'));

// Order id used in the buttons of the test message (Integrations → "Enviar mensaje de prueba").
export const TEST_ORDER_ID = 'prueba';

const confirmVars = (order: OrderItem, currency?: string) => ({
  name: firstName(order.customerName),
  // "1 x Horse Boost" already names the product (Shopify orders): don't repeat it.
  product: order.comboName && order.comboName.includes(order.productName) ? order.comboName : `${order.productName} - ${order.comboName}`,
  total: formatMoney(order.totalAmount, currency || 'COP'),
  city: order.city,
  address: order.address,
});

// The confirmation an order got, as the customer read it (with the template chosen today), for a chat that lost it.
export async function confirmationText(order: OrderItem): Promise<string | null> {
  const template = order.source === 'shopify' ? (await (await import('@/lib/server/shopify-carts')).getShopifySettings()).confirmTemplate : null;
  return confirmText(confirmVars(order, (await getLandingInfo(order.landingPageId)).currency), template || null);
}

// Sends the confirmation template for a new order. Never throws.
export async function sendOrderConfirmation(order: OrderItem, opts: { currency?: string; country?: string; template?: { name: string; lang: string } | null }) {
  if (!opts.template?.name && !(await confirmTemplateEnabled())) return null;
  const to = normalizePhone(order.phone, opts.country);
  const vars = confirmVars(order, opts.currency);
  const result = await sendConfirmTemplate(to, vars, order.id, opts.template);
  const body = result.text || `Plantilla de confirmación: ${vars.name}, ${vars.product}, ${vars.total}, ${vars.city}. [Confirmar pedido] [Cancelar]`;
  // Saved in the chat; a failed save is tried once more (otherwise the chat would start without the confirmation).
  const save = () => recordOutbound({ phone: to, name: order.customerName, orderId: order.id, type: 'template', body, result });
  const later = (ms: number) => () => new Promise((r) => setTimeout(r, ms)).then(save);
  await save()
    .catch(later(1500))
    .catch(later(4000))
    .catch((e) => console.error('WhatsApp: no se pudo guardar el mensaje enviado (se repone al abrir Mensajes)', e));
  return { ok: result.ok, to, messageId: result.messageId, error: result.error, at: new Date().toISOString() };
}

// Sends the confirmation template for an order and saves the result on it (manual button and fallback).
export async function sendConfirmationForOrder(order: OrderItem) {
  const landing = await getLandingInfo(order.landingPageId);
  const whatsapp = await sendOrderConfirmation(order, { currency: landing.currency, country: landing.country });
  if (whatsapp) await patchOrderData(order.id, { whatsapp, waFallbackAt: null });
  return whatsapp;
}

// Cron: customers who didn't write after the landing's redirect get the template.
const FALLBACK_BATCH = 100;
const FALLBACK_AT_ONCE = 8;
export async function processWaFallback(deadline = Date.now() + 40_000) {
  const out: { sent: number; failed: number; error?: string } = { sent: 0, failed: 0 };
  if (!(await confirmTemplateEnabled())) return { ...out, error: 'La plantilla de confirmación no está configurada.' };
  const one = async (due: OrderItem) => {
    // Taken first, so an overlapping run can't send it twice.
    const order = await takeWaFallback(due);
    if (!order || order.whatsapp) return; // a template already went out (e.g. sent by hand)
    const r = await sendConfirmationForOrder(order).catch(async (e: any) => {
      // Keep the reason on the order so the panel shows why it wasn't sent.
      const whatsapp = { ok: false, error: e?.message || String(e), at: new Date().toISOString() };
      await patchOrderData(order.id, { whatsapp }).catch(() => {});
      return whatsapp;
    });
    if (r?.ok) out.sent++;
    else {
      out.failed++;
      out.error = r?.error;
    }
  };
  while (Date.now() < deadline) {
    const due = await dueWaFallbackOrders(FALLBACK_BATCH);
    await eachUntil(due, FALLBACK_AT_ONCE, deadline, one);
    if (due.length < FALLBACK_BATCH) break;
  }
  return out;
}

async function reply(phone: string, text: string, orderId?: string) {
  const result = await sendText(phone, text);
  await recordOutbound({ phone, orderId, type: 'text', body: text, result });
}

const RULE_EVERY_MS = 24 * 3600 * 1000; // the same automatic answer at most once a day per customer
const AWAY_EVERY_MS = 12 * 3600 * 1000; // the out-of-hours message at most once every 12 h

// Keyword answers (e.g. "precio") and the out-of-hours message. Never repeats them to the same customer too often.
export async function autoReply(m: InboundMessage) {
  const cfg = await getAutoSettings();
  const vars = { nombre: firstName(m.profileName || '').replace(/^cliente$/, '') };
  const outbox: { key: string; text: string }[] = [];
  const rule = m.type === 'text' ? matchRule(cfg.rules, m.text) : null;
  if (rule && !(await autoSentRecently(m.from, `rule:${rule.id}`, RULE_EVERY_MS))) outbox.push({ key: `rule:${rule.id}`, text: fillQuickReply(rule.reply, vars) });
  if (cfg.away.enabled && cfg.away.message && !isWorkingTime(cfg.away, cfg.timezone, new Date(m.timestamp)) && !(await autoSentRecently(m.from, 'away', AWAY_EVERY_MS)))
    outbox.push({ key: 'away', text: fillQuickReply(cfg.away.message, vars) });
  if (!outbox.length) return [];
  for (const o of outbox) {
    const result = await sendText(m.from, o.text);
    await recordOutbound({ phone: m.from, type: 'auto', body: o.text, result, auto: true });
  }
  await noteAutoSent(m.from, outbox.map((o) => o.key));
  return outbox.map((o) => o.key);
}

// Stores an incoming message and acts on "Confirmar pedido" / "Cancelar".
async function sendPendingGuidePhoto(phone: string) {
  const pending = (await ordersOfPhone(phone, { since: new Date(Date.now() - 60 * 24 * 3600e3).toISOString() })).filter((o) => o.guidePhotoPending && o.guidePhoto);
  for (const o of pending) {
    await patchOrderData(o.id, { guidePhotoPending: false }); // first, so a second message can't send it twice
    const caption = `📦 Esta es la foto de la guía de tu pedido${o.trackingNumber ? ` (${o.trackingNumber})` : ''}.`;
    const result = await sendMedia(phone, 'image', o.guidePhoto!, { caption });
    await recordOutbound({ phone, orderId: o.id, type: 'image', body: `📷 ${caption}`, result, auto: true, payload: { type: 'image', image: { link: o.guidePhoto!, caption } } });
  }
}

// Our last message in the chat (in the last 48 h) asked the customer to confirm their order.
async function yesConfirms(phone: string): Promise<boolean> {
  const recent = await listMessages(phone, 12).catch(() => []);
  const lastOut = [...recent].reverse().find((x) => x.direction === 'out');
  if (!lastOut || Date.now() - Date.parse(lastOut.created_at) > 48 * 3600_000) return false;
  return asksConfirmation(lastOut.body);
}

export async function handleInbound(m: InboundMessage) {
  const { isNew } = await recordInbound(m);
  if (!isNew) return; // duplicate delivery
  // Nobody can answer what WhatsApp didn't show: a person is told, and the assistant and flows wait for the content.
  if (isUnreadable(m.type)) {
    await (await import('@/lib/server/crm-store')).autoAssign(m.from, 'new').catch((e) => console.error('Asignación automática', e));
    await (await import('@/lib/server/push')).pushToStore({ kind: 'message', chatId: m.from, title: `💬 ${m.profileName || 'Un cliente'} te escribió`, body: m.text });
    return;
  }
  // Voice note: to text first, so the assistant, automatic replies and flows understand it.
  const vn = await import('@/lib/server/voice-notes');
  if (vn.isVoiceNote(m)) {
    const said = await vn.transcribeVoiceNote(m);
    if (said) m = { ...m, text: said, type: 'text' };
  }
  // "No me escriban más": out of the mass sends from now on.
  await (await import('@/lib/server/optout')).noteOptOut(m).catch((e) => console.error('No molestar', e));
  // A guide photo that couldn't go with the template: the customer wrote, so the 24 h window is open now.
  await sendPendingGuidePhoto(m.from).catch((e) => console.error('Foto de guía pendiente', e));

  // Automatic assignment to the team (if it's on and the chat has nobody yet).
  await (await import('@/lib/server/crm-store')).autoAssign(m.from, 'new').catch((e) => console.error('Asignación automática', e));

  // Buttons on the test message sent from Integrations.
  if (m.orderId === TEST_ORDER_ID) {
    await reply(m.from, 'Mensaje de prueba recibido ✅ La confirmación de pedidos por WhatsApp funciona.');
    return;
  }

  // "Confirmar cita" / "Cancelar cita" on an appointment reminder.
  if (m.appt) {
    await appointmentButton(m as InboundMessage & { appt: NonNullable<InboundMessage['appt']> });
    return;
  }

  // "Confirmar pedido" / "No, gracias" on a Shopify abandoned cart.
  if (m.cart) {
    const carts = await import('@/lib/server/shopify-carts');
    const text = await carts.cartButton(m.from, m.cart.action, m.cart.token);
    await carts.replyText(m.from, text);
    // Missing address: a person completes it (the assistant can't change a Shopify order).
    if (m.cart.action === 'confirm' && /necesitamos la direcci/.test(text)) {
      const { setBotState } = await import('@/lib/server/bot');
      await setBotState(m.from, { paused: true, pausedAt: new Date().toISOString(), reason: 'handoff', note: 'Carrito de Shopify confirmado: falta la dirección completa.' }).catch(() => {});
      await (await import('@/lib/server/push')).pushToStore({ kind: 'handoff', chatId: m.from, title: `🛒 ${m.profileName || 'Un cliente'} confirmó su carrito`, body: 'Falta la dirección completa: complétala en el pedido.' }).catch(() => {});
    }
    return;
  }

  // The message names an order (e.g. the landing's pre-filled "Quiero confirmar mi pedido LP-12345"):
  // show that order next to the chat even if no action follows.
  if (m.orderNumber) {
    const named = await findOrderByNumber(m.orderNumber);
    if (named) await linkConversationOrder(m.from, named.id);
  }
  // A normal chat message (the assistant, automatic replies and flows).
  const asChat = async (msg: InboundMessage) => {
    // A normal chat message: answer it automatically if a rule or the out-of-hours message applies.
    // The AI assistant answers if it's on; otherwise (or if it fails) the keyword / out-of-hours replies.
    const fallback = () => autoReply(msg).catch((e) => console.error('WhatsApp: respuesta automática falló', e));
    const byBot = await botTakesMessage(msg, fallback).catch((e) => {
      console.error('Asistente IA: no se pudo iniciar', e);
      return false;
    });
    if (!byBot) {
      // A new address, name or note for the order that hasn't left: the order is updated and the customer told.
      const updated = msg.text ? await (await import('@/lib/server/order-changes')).applyChatChange(msg.from, msg.text) : null;
      if (updated) await reply(msg.from, updated);
      else await fallback();
      // Nobody but a person will answer this one: tell them on their phone.
      await (await import('@/lib/server/push')).pushToStore({ kind: 'message', chatId: msg.from, title: `💬 ${msg.profileName || 'Un cliente'} te escribió`, body: msg.text || 'Te envió un archivo.' });
    }
    // The store's own flows ("un cliente escribe una palabra clave"), after the reply.
    if (msg.text) await (await import('@/lib/server/flows')).emitFlowEvent({ type: 'message', phone: msg.from, text: msg.text, name: msg.profileName });
  };
  // A plain "sí" right after our message asking to confirm (template, retoma) confirms the pending order.
  if (!m.intent && m.type === 'text' && isPlainYes(m.text) && (await yesConfirms(m.from))) m = { ...m, intent: 'confirm' };
  if (!m.intent) return asChat(m);

  const order = m.orderNumber ? await findOrderByNumber(m.orderNumber, true) : await findPendingOrder(m.from, m.orderId);
  // A "Confirmar pedido" / "Cancelar" tap with no order behind it (e.g. a template from a mass send) is a chat
  // message: the assistant (or a person) answers it.
  if (!order && !m.orderId && !m.orderNumber) return asChat({ ...m, intent: null });
  if (!order) {
    await reply(
      m.from,
      m.orderId || m.orderNumber
        ? 'Este pedido ya no está pendiente de confirmación. Si necesitas cambiar algo, escríbenos por aquí.'
        : 'No encontramos un pedido pendiente con este número. Si necesitas ayuda, escríbenos por aquí.',
    );
    return;
  }
  if (m.orderNumber) {
    await linkConversationOrder(m.from, order.id);
    // Note where the confirmation came from (the WhatsApp number may differ from the one in the form).
    await patchOrderData(order.id, { confirmedVia: 'whatsapp', whatsappFrom: m.from }).catch(() => {});
  }
  await linkConversationOrder(m.from, order.id);
  const name = firstName(order.customerName);
  if (m.intent === 'confirm') {
    await updateOrderStatus(order.id, 'confirmed_by_voice');
    await reply(m.from, `¡Gracias, ${name}! Tu pedido ${order.orderNumber} quedó confirmado. Te avisaremos cuando vaya en camino.`, order.id);
  } else if (m.intent === 'edit') {
    // "Actualizar datos": the order stays as it is; a person changes what the customer says.
    await reply(m.from, `Claro, ${name}. Escríbenos aquí qué dato quieres cambiar de tu pedido ${order.orderNumber} (dirección, ciudad, producto…) y lo corregimos antes de despacharlo.`, order.id);
    await patchOrderData(order.id, { changeRequestedAt: new Date().toISOString(), dataChangeAt: new Date().toISOString() }).catch(() => {});
    await (await import('@/lib/server/crm-store')).tagDataChange(m.from).catch(() => {});
    const { changeAsked, setBotState } = await import('@/lib/server/bot');
    await setBotState(m.from, { paused: true, pausedAt: new Date().toISOString(), reason: 'handoff', note: changeAsked(order.orderNumber) }).catch(() => {});
    await (await import('@/lib/server/push'))
      .pushToStore({ kind: 'handoff', chatId: m.from, title: `✏️ ${name || 'Un cliente'} quiere cambiar su pedido`, body: `${order.orderNumber}: responde en el chat y usa «Editar pedido».` })
      .catch(() => {});
  } else {
    await updateOrderStatus(order.id, 'cancelled');
    await reply(m.from, `Listo, ${name}. Cancelamos tu pedido ${order.orderNumber}. Si fue un error, escríbenos por aquí.`, order.id);
  }
}
