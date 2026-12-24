// Custom flows: "when X happens → (if …) → (wait) → do Y". Shared by the panel and the server.
import { ORDER_STATUS_NAME, orderStatusName } from '@/lib/order-status';
import type { OrderStatus } from '@/lib/types';
import type { AppointmentStatus } from '@/lib/agenda';
import { isShipStage, type ShipStage } from '@/lib/shipping';

export type FlowTrigger =
  | { type: 'order_created' }
  | { type: 'order_status'; status: OrderStatus }
  | { type: 'shipping_update'; stage: ShipStage }
  | { type: 'message_keyword'; keywords: string[] }
  | { type: 'chat_idle'; hours: number }
  | { type: 'appointment_created' }
  | { type: 'appointment_status'; status: AppointmentStatus };

export type ConditionField = 'status' | 'pending' | 'origin' | 'product' | 'total' | 'city' | 'department' | 'fromAd' | 'service';
export type ConditionOp = 'is' | 'is_not' | 'gt' | 'lt' | 'contains';
export interface FlowCondition {
  field: ConditionField;
  op: ConditionOp;
  value: string;
}

export type FlowAction =
  | { type: 'send_template'; template: string; lang: string; vars: string[]; textIfOpen?: string } // textIfOpen: free text instead, if the customer wrote in the last 24 h
  | { type: 'send_text'; text: string }
  | { type: 'ai_call' }
  | { type: 'set_status'; status: OrderStatus }
  | { type: 'tag_chat'; tagId: string }
  | { type: 'assign_chat'; agentId: string }
  | { type: 'notify_team'; text: string }
  | { type: 'webhook'; url: string };

export interface Flow {
  id: string;
  name: string;
  enabled: boolean;
  trigger: FlowTrigger;
  conditions: FlowCondition[];
  waitMinutes: number; // 0 = right away
  actions: FlowAction[];
  createdAt: string;
}

export interface FlowStats {
  runs: number;
  failed: number;
  lastAt?: string;
  lastError?: string;
}

export interface FlowLogItem {
  at: string;
  flowId: string;
  flowName: string;
  subject: string; // "Pedido LP-123 · Laura", "Chat +57300…"
  ok: boolean;
  skipped?: string; // the conditions didn't match, or nothing to do
  steps: { action: string; ok: boolean; error?: string; note?: string }[];
}

export const ORDER_STATUS_OPTIONS: { id: OrderStatus; label: string }[] = (['pending_call', 'confirmed_by_voice', 'needs_review', 'unanswered', 'shipped', 'admitted', 'delivered', 'returned', 'cancelled', 'duplicate', 'no_coverage'] as OrderStatus[]).map((id) => ({ id, label: orderStatusName(id) }));
export const APPT_STATUS_OPTIONS: { id: AppointmentStatus; label: string }[] = [
  { id: 'confirmed', label: 'Confirmada' },
  { id: 'cancelled', label: 'Cancelada' },
  { id: 'completed', label: 'Asistió' },
  { id: 'no_show', label: 'No llegó' },
];
export const statusLabel = (s: string) =>
  ORDER_STATUS_NAME[s as OrderStatus] || APPT_STATUS_OPTIONS.find((o) => o.id === s)?.label || (s === 'pending' ? 'Pendiente' : s);

export const TRIGGERS: { type: FlowTrigger['type']; label: string; business: 'orders' | 'appointments' | 'both' }[] = [
  { type: 'order_created', label: 'Entra un pedido', business: 'orders' },
  { type: 'order_status', label: 'Un pedido cambia de estado', business: 'orders' },
  { type: 'shipping_update', label: 'La transportadora actualiza el envío', business: 'orders' },
  { type: 'appointment_created', label: 'Se agenda una cita', business: 'appointments' },
  { type: 'appointment_status', label: 'Una cita cambia de estado', business: 'appointments' },
  { type: 'message_keyword', label: 'Un cliente escribe una palabra clave', business: 'both' },
  { type: 'chat_idle', label: 'Un cliente lleva horas sin responder', business: 'both' },
];

export const ACTIONS: { type: FlowAction['type']; label: string; needsOrder?: boolean; needsChat?: boolean }[] = [
  { type: 'send_template', label: 'Mandar una plantilla de WhatsApp' },
  { type: 'send_text', label: 'Mandar un mensaje de texto (si escribió en las últimas 24 h)' },
  { type: 'ai_call', label: 'Llamar con la IA', needsOrder: true },
  { type: 'set_status', label: 'Cambiar el estado del pedido', needsOrder: true },
  { type: 'tag_chat', label: 'Poner una etiqueta al chat' },
  { type: 'assign_chat', label: 'Asignar el chat a un asesor' },
  { type: 'notify_team', label: 'Avisarle al equipo por correo' },
  { type: 'webhook', label: 'Enviar los datos a otra app (Make, Zapier, n8n…)' },
];

export const CONDITION_FIELDS: { id: ConditionField; label: string; kind: 'text' | 'number' | 'status' | 'bool' | 'origin'; business: 'orders' | 'appointments' | 'both' }[] = [
  { id: 'status', label: 'Estado actual', kind: 'status', business: 'both' },
  { id: 'pending', label: 'Sigue sin confirmar', kind: 'bool', business: 'orders' },
  { id: 'origin', label: 'Origen del pedido', kind: 'origin', business: 'orders' },
  { id: 'product', label: 'Producto', kind: 'text', business: 'orders' },
  { id: 'total', label: 'Valor del pedido', kind: 'number', business: 'orders' },
  { id: 'city', label: 'Ciudad', kind: 'text', business: 'orders' },
  { id: 'department', label: 'Departamento', kind: 'text', business: 'orders' },
  { id: 'service', label: 'Servicio', kind: 'text', business: 'appointments' },
  { id: 'fromAd', label: 'Llegó desde un anuncio', kind: 'bool', business: 'both' },
];

// Words the store can put in messages, template variables and emails.
export const VARIABLES: { token: string; label: string }[] = [
  { token: '{nombre}', label: 'Nombre del cliente' },
  { token: '{pedido}', label: 'Número de pedido' },
  { token: '{producto}', label: 'Producto' },
  { token: '{total}', label: 'Total' },
  { token: '{ciudad}', label: 'Ciudad' },
  { token: '{direccion}', label: 'Dirección' },
  { token: '{guia}', label: 'Número de guía' },
  { token: '{link_guia}', label: 'Link de la guía' },
  { token: '{transportadora}', label: 'Transportadora' },
  { token: '{estado}', label: 'Estado' },
  { token: '{estado_envio}', label: 'Estado del envío (transportadora)' },
  { token: '{novedad}', label: 'Novedad del envío' },
  { token: '{telefono}', label: 'Celular' },
  { token: '{servicio}', label: 'Servicio de la cita' },
  { token: '{fecha_cita}', label: 'Fecha y hora de la cita' },
  { token: '{profesional}', label: 'Profesional' },
];

// What goes in {{n}} when the words just before it leave no doubt ("la transportadora {{1}}", "Número de guía: {{2}}",
// "Hola {{1}}"); null when they do.
export function sureToken(body: string, n: number): string | null {
  const parts = body.split(`{{${n}}}`);
  if (parts.length < 2) return null;
  // Only this variable's own words: not past the one before it.
  const before = plain(parts[0].split('}}').pop() || '').slice(-40);
  const ends = (re: string) => new RegExp(`(^|[^a-z])(${re})[^a-z0-9]*$`).test(before);
  if (ends('hola|buen[oa]s? (dias|tardes|noches)|buenas')) return '{nombre}';
  if (ends('(link|enlace)( de (la |tu )?(guia|rastreo))?')) return '{link_guia}';
  if (ends('transportadora( es)?')) return '{transportadora}';
  if (ends('(guia|rastreo)( es| no| n| numero)?')) return '{guia}';
  if (ends('(pedido|orden)( no| n| numero)')) return '{pedido}';
  if (ends('direccion')) return '{direccion}';
  if (ends('producto')) return '{producto}';
  if (ends('total|total a pagar|valor a pagar')) return '{total}';
  if (ends('ciudad')) return '{ciudad}';
  if (ends('novedad')) return '{novedad}';
  return null;
}
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// The variables of a template just chosen: what its words say, else what was there if no other place took it.
export function varsFor(body: string, count: number, prev: string[]): string[] {
  const sure = Array.from({ length: count }, (_, k) => sureToken(body, k + 1));
  return sure.map((s, k) => s || (prev[k] && !sure.includes(prev[k]) ? prev[k] : ''));
}

// Before sending: a name, carrier or guide that was put in another one's place ("la transportadora Julieth").
const MIXED = ['{nombre}', '{transportadora}', '{guia}'];
export const fixMixedVars = (body: string, vars: string[]): string[] =>
  vars.map((v, k) => {
    const s = sureToken(body, k + 1);
    return s && MIXED.includes(s) && MIXED.includes(v.trim()) ? s : v;
  });

export const WAIT_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'De inmediato' },
  { minutes: 30, label: '30 minutos' },
  { minutes: 60, label: '1 hora' },
  { minutes: 120, label: '2 horas' },
  { minutes: 180, label: '3 horas' },
  { minutes: 360, label: '6 horas' },
  { minutes: 720, label: '12 horas' },
  { minutes: 1380, label: '23 horas (antes de que cierre la ventana de 24 h)' },
  { minutes: 1440, label: '1 día' },
  { minutes: 2880, label: '2 días' },
  { minutes: 4320, label: '3 días' },
  { minutes: 7200, label: '5 días' },
  { minutes: 10080, label: '7 días' },
  { minutes: 20160, label: '14 días' },
  { minutes: 43200, label: '30 días' },
];
export const IDLE_HOURS = [1, 2, 3, 6, 12, 20];
export const MAX_FLOWS = 30;

const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const isOrderStatus = (s: unknown): s is OrderStatus => ORDER_STATUS_OPTIONS.some((o) => o.id === s) || s === 'calling' || s === 'retry_scheduled';
const isApptStatus = (s: unknown): s is AppointmentStatus => APPT_STATUS_OPTIONS.some((o) => o.id === s);

// Webhooks only go to public https addresses (never to the server's own network).
export function webhookUrlError(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'La dirección del webhook no es válida.';
  }
  if (u.protocol !== 'https:') return 'El webhook debe empezar por https://';
  const h = u.hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
    h.startsWith('[') ||
    !h.includes('.')
  )
    return 'El webhook debe ser una dirección pública de internet.';
  return null;
}

function cleanTrigger(t: any): FlowTrigger | string {
  switch (t?.type) {
    case 'order_created':
    case 'appointment_created':
      return { type: t.type };
    case 'order_status':
      return isOrderStatus(t.status) ? { type: 'order_status', status: t.status } : 'Elige a qué estado cambia el pedido.';
    case 'shipping_update':
      return isShipStage(t.stage) ? { type: 'shipping_update', stage: t.stage } : 'Elige qué cambio del envío.';
    case 'appointment_status':
      return isApptStatus(t.status) ? { type: 'appointment_status', status: t.status } : 'Elige a qué estado cambia la cita.';
    case 'message_keyword': {
      const keywords = (Array.isArray(t.keywords) ? t.keywords : String(t.keywords || '').split(','))
        .map((k: unknown) => str(k, 40).toLowerCase())
        .filter(Boolean)
        .slice(0, 20);
      return keywords.length ? { type: 'message_keyword', keywords } : 'Escribe al menos una palabra clave.';
    }
    case 'chat_idle': {
      const hours = Number(t.hours);
      return { type: 'chat_idle', hours: IDLE_HOURS.includes(hours) ? hours : 3 };
    }
    default:
      return 'Elige cuándo se activa el flujo.';
  }
}

function cleanAction(a: any): FlowAction | string {
  switch (a?.type) {
    case 'send_template': {
      const template = str(a.template, 120).replace(/[^a-z0-9_]/g, '');
      if (!template) return 'Elige la plantilla de WhatsApp.';
      const vars = (Array.isArray(a.vars) ? a.vars : []).slice(0, 10).map((v: unknown) => str(v, 300));
      const empty = vars.findIndex((v: string) => !v);
      if (empty >= 0) return `Completa la variable {{${empty + 1}}} de la plantilla.`;
      const textIfOpen = str(a.textIfOpen, 2000);
      return { type: 'send_template', template, lang: str(a.lang, 12) || 'es', vars, ...(textIfOpen ? { textIfOpen } : {}) };
    }
    case 'send_text': {
      const text = str(a.text, 2000);
      return text ? { type: 'send_text', text } : 'Escribe el mensaje.';
    }
    case 'ai_call':
      return { type: 'ai_call' };
    case 'set_status':
      return isOrderStatus(a.status) ? { type: 'set_status', status: a.status } : 'Elige el nuevo estado del pedido.';
    case 'tag_chat':
      return str(a.tagId, 60) ? { type: 'tag_chat', tagId: str(a.tagId, 60) } : 'Elige la etiqueta.';
    case 'assign_chat':
      return str(a.agentId, 60) ? { type: 'assign_chat', agentId: str(a.agentId, 60) } : 'Elige el asesor.';
    case 'notify_team': {
      const text = str(a.text, 2000);
      return text ? { type: 'notify_team', text } : 'Escribe el aviso para el equipo.';
    }
    case 'webhook': {
      const url = str(a.url, 500);
      const err = webhookUrlError(url);
      return err || { type: 'webhook', url };
    }
    default:
      return 'Acción desconocida.';
  }
}

export function cleanFlow(input: any): Flow | string {
  const name = str(input?.name, 80);
  if (!name) return 'Ponle un nombre al flujo.';
  const trigger = cleanTrigger(input?.trigger);
  if (typeof trigger === 'string') return `${name}: ${trigger}`;
  const conditions: FlowCondition[] = [];
  for (const c of Array.isArray(input?.conditions) ? input.conditions.slice(0, 5) : []) {
    if (!CONDITION_FIELDS.some((f) => f.id === c?.field)) continue;
    const op: ConditionOp = ['is', 'is_not', 'gt', 'lt', 'contains'].includes(c?.op) ? c.op : 'is';
    const value = str(c?.value, 120);
    if (!value) return `${name}: completa el valor de la condición.`;
    conditions.push({ field: c.field, op, value });
  }
  const actions: FlowAction[] = [];
  for (const a of Array.isArray(input?.actions) ? input.actions.slice(0, 5) : []) {
    const clean = cleanAction(a);
    if (typeof clean === 'string') return `${name}: ${clean}`;
    actions.push(clean);
  }
  if (!actions.length) return `${name}: agrega al menos una acción.`;
  // Calls and order status need an order (chats use the order linked to them, if any).
  if (trigger.type.startsWith('appointment') && actions.some((a) => a.type === 'ai_call' || a.type === 'set_status'))
    return `${name}: llamar con IA y cambiar el estado del pedido solo sirven para pedidos.`;
  const wait = Number(input?.waitMinutes);
  return {
    id: str(input?.id, 60) || `flow_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name,
    enabled: input?.enabled !== false,
    trigger,
    conditions,
    waitMinutes: WAIT_OPTIONS.some((w) => w.minutes === wait) ? wait : 0,
    actions,
    createdAt: str(input?.createdAt, 40) || new Date().toISOString(),
  };
}

export function cleanFlows(input: unknown): Flow[] | string {
  if (!Array.isArray(input)) return 'Lista de flujos inválida.';
  if (input.length > MAX_FLOWS) return `Máximo ${MAX_FLOWS} flujos por tienda.`;
  const out: Flow[] = [];
  for (const f of input) {
    const c = cleanFlow(f);
    if (typeof c === 'string') return c;
    if (out.some((x) => x.id === c.id)) c.id = `${c.id}_${out.length}`;
    out.push(c);
  }
  return out;
}

// Ready-made flows the store can add with one click (then pick the template / tag / agent).
export interface FlowRecipe {
  id: string;
  business: 'orders' | 'appointments';
  title: string;
  hint: string;
  flow: Omit<Flow, 'id' | 'createdAt' | 'enabled'>;
}
export const RECIPES: FlowRecipe[] = [
  {
    id: 'in_process',
    business: 'orders',
    title: 'Aviso: tu pedido está en proceso',
    hint: 'Cuando el pedido queda confirmado, 30 minutos después le avisa que ya se está preparando (plantilla «Pedido en proceso»).',
    flow: {
      name: 'Pedido en proceso',
      trigger: { type: 'order_status', status: 'confirmed_by_voice' },
      conditions: [],
      waitMinutes: 30,
      actions: [{ type: 'send_template', template: 'pedido_en_proceso', lang: 'es', vars: ['{nombre}', '{producto}', '{ciudad}', '{total}'] }],
    },
  },
  {
    id: 'retoma_1',
    business: 'orders',
    title: 'Retoma 1: sin confirmar a las 3 h (Shopify)',
    hint: 'Si el pedido de Shopify sigue sin confirmar 3 h después de entrar, le escribe al cliente. Si el cliente escribió en las últimas 24 h va un texto gratis; si no, la plantilla. Quita la condición de origen para usarlo con todos los pedidos.',
    flow: {
      name: 'Retoma 1 (3 h)',
      trigger: { type: 'order_created' },
      conditions: [
        { field: 'pending', op: 'is', value: 'si' },
        { field: 'origin', op: 'is', value: 'shopify' },
      ],
      waitMinutes: 180,
      actions: [{ type: 'send_template', template: 'retoma_pedido_1', lang: 'es', vars: ['{nombre}', '{producto}', '{total}'], textIfOpen: 'Hola {nombre} 👋 Seguimos con tu pedido {pedido} de {producto} por {total}. ¿Lo despachamos hoy? Responde *CONFIRMO* o dinos qué quieres cambiar.' }],
    },
  },
  {
    id: 'retoma_2',
    business: 'orders',
    title: 'Retoma 2: sin confirmar a las 12 h (Shopify)',
    hint: 'Si el pedido de Shopify sigue sin confirmar 12 h después de entrar, le escribe al cliente. Si el cliente escribió en las últimas 24 h va un texto gratis; si no, la plantilla. Quita la condición de origen para usarlo con todos los pedidos.',
    flow: {
      name: 'Retoma 2 (12 h)',
      trigger: { type: 'order_created' },
      conditions: [
        { field: 'pending', op: 'is', value: 'si' },
        { field: 'origin', op: 'is', value: 'shopify' },
      ],
      waitMinutes: 720,
      actions: [{ type: 'send_template', template: 'retoma_pedido_2', lang: 'es', vars: ['{nombre}', '{producto}', '{total}'], textIfOpen: 'Hola {nombre}, tu pedido {pedido} sigue apartado 📦 Solo falta tu confirmación para enviarlo. ¿Lo despachamos? Responde *CONFIRMO*.' }],
    },
  },
  {
    id: 'retoma_3',
    business: 'orders',
    title: 'Retoma 3: sin confirmar a las 23 h (Shopify)',
    hint: 'Si el pedido de Shopify sigue sin confirmar 23 h después de entrar, le escribe al cliente. Si el cliente escribió en las últimas 24 h va un texto gratis; si no, la plantilla. Quita la condición de origen para usarlo con todos los pedidos.',
    flow: {
      name: 'Retoma 3 (23 h)',
      trigger: { type: 'order_created' },
      conditions: [
        { field: 'pending', op: 'is', value: 'si' },
        { field: 'origin', op: 'is', value: 'shopify' },
      ],
      waitMinutes: 1380,
      actions: [{ type: 'send_template', template: 'retoma_pedido_3', lang: 'es', vars: ['{nombre}', '{producto}', '{total}'], textIfOpen: '{nombre}, es el último aviso: si no confirmamos tu pedido {pedido} hoy, se libera. ¿Te lo enviamos? Responde *CONFIRMO* 🙌' }],
    },
  },
  {
    id: 'shipped',
    business: 'orders',
    title: 'Aviso de envío con la guía',
    hint: 'Cuando marcas un pedido como enviado, le llega al cliente su número de guía.',
    flow: { name: 'Aviso de envío', trigger: { type: 'order_status', status: 'shipped' }, conditions: [], waitMinutes: 0, actions: [{ type: 'send_template', template: '', lang: 'es', vars: ['{nombre}', '{guia}', '{transportadora}'] }] },
  },
  {
    id: 'ship_guide',
    business: 'orders',
    title: 'Guía generada (Pregona)',
    hint: 'Cuando Pregona avisa que el pedido ya tiene guía, le llega al cliente con la transportadora. Si usas esta, no prendas también «Aviso de envío con la guía».',
    flow: { name: 'Guía generada', trigger: { type: 'shipping_update', stage: 'guide' }, conditions: [], waitMinutes: 0, actions: [{ type: 'send_template', template: '', lang: 'es', vars: ['{nombre}', '{guia}', '{transportadora}'] }] },
  },
  {
    id: 'ship_delivery',
    business: 'orders',
    title: 'Tu pedido sale hoy a entrega (Pregona)',
    hint: 'Cuando la transportadora lo pone en reparto, le pide al cliente estar pendiente y tener el dinero listo.',
    flow: { name: 'Pedido en reparto', trigger: { type: 'shipping_update', stage: 'delivery' }, conditions: [], waitMinutes: 0, actions: [{ type: 'send_template', template: '', lang: 'es', vars: ['{nombre}', '{producto}', '{total}'] }] },
  },
  {
    id: 'ship_novelty',
    business: 'orders',
    title: 'Novedad en el envío (Pregona)',
    hint: 'Cuando la transportadora reporta una novedad, le avisa al cliente con el motivo para que responda y no se devuelva.',
    flow: { name: 'Novedad en el envío', trigger: { type: 'shipping_update', stage: 'novelty' }, conditions: [], waitMinutes: 0, actions: [{ type: 'send_template', template: '', lang: 'es', vars: ['{nombre}', '{novedad}', '{guia}'] }] },
  },
  {
    id: 'review',
    business: 'orders',
    title: 'Reseña o recompra',
    hint: '5 días después de entregado, le pide su opinión u ofrece volver a comprar.',
    flow: { name: 'Reseña después de la entrega', trigger: { type: 'order_status', status: 'delivered' }, conditions: [], waitMinutes: 7200, actions: [{ type: 'send_template', template: '', lang: 'es', vars: ['{nombre}', '{producto}'] }] },
  },
  {
    id: 'vip',
    business: 'orders',
    title: 'Pedidos grandes a un asesor',
    hint: 'Los pedidos de más de $300.000 se asignan a una persona y se etiquetan.',
    flow: { name: 'Pedidos grandes', trigger: { type: 'order_created' }, conditions: [{ field: 'total', op: 'gt', value: '300000' }], waitMinutes: 0, actions: [{ type: 'assign_chat', agentId: '' }, { type: 'tag_chat', tagId: '' }] },
  },
  {
    id: 'stuck',
    business: 'orders',
    title: 'Pedido sin confirmar en 2 horas',
    hint: 'Si a las 2 horas sigue pendiente, te avisa por correo para llamarlo.',
    flow: {
      name: 'Pedido sin confirmar',
      trigger: { type: 'order_created' },
      conditions: [{ field: 'status', op: 'is', value: 'pending_call' }],
      waitMinutes: 120,
      actions: [{ type: 'notify_team', text: 'El pedido {pedido} de {nombre} ({telefono}) lleva 2 horas sin confirmar. Total {total}, {ciudad}.' }],
    },
  },
  {
    id: 'returned',
    business: 'orders',
    title: 'Pedido cancelado: avisar al equipo',
    hint: 'Cada cancelación llega a tu correo con los datos del cliente.',
    flow: { name: 'Aviso de cancelación', trigger: { type: 'order_status', status: 'cancelled' }, conditions: [], waitMinutes: 0, actions: [{ type: 'notify_team', text: 'Se canceló el pedido {pedido} de {nombre} ({telefono}): {producto}, {total}.' }] },
  },
  {
    id: 'sheet',
    business: 'orders',
    title: 'Copiar pedidos a otra app',
    hint: 'Manda cada pedido a Make, Zapier o n8n (por ejemplo, a un Google Sheet).',
    flow: { name: 'Pedidos a Google Sheets', trigger: { type: 'order_created' }, conditions: [], waitMinutes: 0, actions: [{ type: 'webhook', url: '' }] },
  },
  {
    id: 'appt_noshow',
    business: 'appointments',
    title: 'No llegó: invitar a reagendar',
    hint: 'Si el cliente no llegó, al día siguiente le escribe para darle otra cita.',
    flow: { name: 'Reagendar a quien no llegó', trigger: { type: 'appointment_status', status: 'no_show' }, conditions: [], waitMinutes: 1440, actions: [{ type: 'send_template', template: '', lang: 'es', vars: ['{nombre}', '{servicio}'] }] },
  },
  {
    id: 'appt_cancel',
    business: 'appointments',
    title: 'Cita cancelada: avisar al equipo',
    hint: 'Para que puedas llenar ese espacio con otro cliente.',
    flow: { name: 'Aviso de cita cancelada', trigger: { type: 'appointment_status', status: 'cancelled' }, conditions: [], waitMinutes: 0, actions: [{ type: 'notify_team', text: 'Se canceló la cita de {nombre} ({telefono}): {servicio}, {fecha_cita} con {profesional}.' }] },
  },
  {
    id: 'appt_thanks',
    business: 'appointments',
    title: 'Gracias por venir',
    hint: 'Cuando marcas "Asistió", 2 horas después le agradece y pide una reseña.',
    flow: { name: 'Gracias por venir', trigger: { type: 'appointment_status', status: 'completed' }, conditions: [], waitMinutes: 120, actions: [{ type: 'send_template', template: '', lang: 'es', vars: ['{nombre}'] }] },
  },
  {
    id: 'appt_sheet',
    business: 'appointments',
    title: 'Copiar citas a otra app',
    hint: 'Manda cada cita nueva a Make, Zapier o n8n.',
    flow: { name: 'Citas a otra app', trigger: { type: 'appointment_created' }, conditions: [], waitMinutes: 0, actions: [{ type: 'webhook', url: '' }] },
  },
];
