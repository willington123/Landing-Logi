// Rules for building a WhatsApp template by hand (shared by the builder and the server).
// Meta rejects templates whose variables are out of order, at the very start or end, side by side,
// or too many for the amount of text.

export interface VarKind {
  id: string;
  label: string;
  example: string;
}

// Data the store can drop into a message, with the example Meta needs to review it.
export const VAR_KINDS: VarKind[] = [
  { id: 'name', label: 'Nombre del cliente', example: 'Laura' },
  { id: 'product', label: 'Producto', example: 'Horse Boost x2' },
  { id: 'total', label: 'Total a pagar', example: '$99.000' },
  { id: 'city', label: 'Ciudad', example: 'Medellín' },
  { id: 'address', label: 'Dirección', example: 'Calle 45 # 10-20' },
  { id: 'order', label: 'N.º de pedido', example: 'LP-12345' },
  { id: 'carrier', label: 'Transportadora', example: 'Servientrega' },
  { id: 'guide', label: 'N.º de guía', example: '240012345678' },
  { id: 'other', label: 'Otro dato', example: '' },
];

export const MAX_BUTTONS = 3;
export const MAX_BUTTON_CHARS = 25;

// Variable numbers in order of appearance (repeats kept once).
export function varNumbers(body: string): number[] {
  return Array.from(new Set(Array.from(body.matchAll(/\{\{(\d+)\}\}/g)).map((m) => Number(m[1]))));
}

// Renumber variables 1, 2, 3… in order of appearance. Returns the new body and old → new numbers.
export function renumber(body: string): { body: string; map: Record<number, number> } {
  const map: Record<number, number> = {};
  varNumbers(body).forEach((n, i) => (map[n] = i + 1));
  return { body: body.replace(/\{\{(\d+)\}\}/g, (_, n) => `{{${map[Number(n)]}}}`), map };
}

export interface Problem {
  text: string;
  fix?: 'renumber';
}

export function templateProblems(t: { body: string; buttons: string[]; category: string; examples?: string[] }): Problem[] {
  const out: Problem[] = [];
  const body = t.body.trim();
  const nums = varNumbers(body);
  if (body.length > 1024) out.push({ text: `El mensaje tiene ${body.length} caracteres; el máximo es 1024.` });
  if (nums.some((n, i) => n !== i + 1)) out.push({ text: 'Los datos deben ir numerados en orden: {{1}}, {{2}}, {{3}}…', fix: 'renumber' });
  if (/^\{\{\d+\}\}/.test(body)) out.push({ text: 'El mensaje no puede empezar con un dato. Ej.: "Hola {{1}}" en vez de "{{1}}, hola".' });
  if (/\{\{\d+\}\}[\s.!?¡¿…]*$/.test(body)) out.push({ text: 'El mensaje no puede terminar con un dato. Agrega una frase después (ej. "¡Gracias!").' });
  if (/\{\{\d+\}\}\s*\{\{\d+\}\}/.test(body)) out.push({ text: 'Hay dos datos seguidos. Pon palabras entre ellos.' });
  const words = body.replace(/\{\{\d+\}\}/g, ' ').split(/\s+/).filter((w) => /[a-záéíóúñü]/i.test(w)).length;
  if (nums.length && words < nums.length * 3) out.push({ text: 'Tiene muchos datos para tan poco texto: Meta suele rechazarla. Escribe un poco más.' });
  if (t.examples && nums.some((_, i) => !String(t.examples![i] || '').trim())) out.push({ text: 'Escribe un ejemplo para cada dato: Meta los usa para revisar la plantilla.' });
  const btns = t.buttons.map((b) => b.trim()).filter(Boolean);
  if (btns.length > MAX_BUTTONS) out.push({ text: `Máximo ${MAX_BUTTONS} botones.` });
  if (btns.some((b) => b.length > MAX_BUTTON_CHARS)) out.push({ text: `Cada botón puede tener máximo ${MAX_BUTTON_CHARS} caracteres.` });
  if (new Set(btns.map((b) => b.toLowerCase())).size < btns.length) out.push({ text: 'Hay dos botones con el mismo texto.' });
  if (t.category === 'UTILITY' && /descuento|oferta|promo|gratis|rebaja|% ?off|\d+ ?%|black friday|últimas unidades/i.test(body))
    out.push({ text: 'Suena a promoción: Meta la rechaza o la pasa a Marketing. Elige Marketing o quita la oferta.' });
  return out;
}

// Ready examples to start from (the store edits them before sending to Meta).
export interface Starter {
  title: string;
  category: 'UTILITY' | 'MARKETING';
  name: string;
  body: string;
  vars: string[]; // VAR_KINDS ids, in order {{1}}, {{2}}…
  buttons: string[];
}

export const STARTERS: Starter[] = [
  {
    title: 'Pedido en camino',
    category: 'UTILITY',
    name: 'pedido_en_camino',
    body: 'Hola {{1}} 👋 Tu pedido de {{2}} ya va en camino con {{3}}. Tu número de guía es {{4}}. Recuerda tener listo el pago de {{5}} al recibir. ¡Gracias por tu compra!',
    vars: ['name', 'product', 'carrier', 'guide', 'total'],
    buttons: [],
  },
  {
    title: 'Pedido sin confirmar',
    category: 'UTILITY',
    name: 'pedido_sin_confirmar',
    body: 'Hola {{1}}, recibimos tu pedido de {{2}} por {{3}}, pero aún no lo has confirmado. ¿Te lo enviamos? Pagas al recibir.',
    vars: ['name', 'product', 'total'],
    buttons: ['Sí, envíenlo', 'Cancelar pedido'],
  },
  {
    title: 'Cliente interesado (seguimiento)',
    category: 'MARKETING',
    name: 'seguimiento_interes',
    body: 'Hola {{1}} 😊 Hace unos días nos preguntaste por {{2}}. ¿Todavía te interesa? Hoy tienes envío gratis y pagas al recibir.',
    vars: ['name', 'product'],
    buttons: ['Sí, me interesa', 'No, gracias'],
  },
  {
    title: 'Oferta para clientes',
    category: 'MARKETING',
    name: 'oferta_clientes',
    body: 'Hola {{1}} 🎁 Por ser cliente tienes un precio especial en {{2}} solo por hoy. ¿Quieres que te lo separemos?',
    vars: ['name', 'product'],
    buttons: ['Quiero la oferta', 'No, gracias'],
  },
];
