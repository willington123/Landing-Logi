// "Deja listo tu WhatsApp": what is still missing after connecting the number, from what Meta and the chats say.
// ok = done · todo = the store has to do it · wait = Meta (or the phone) has to answer · problem = something to fix ·
// optional = this store doesn't need it.
export type ReadyState = 'ok' | 'todo' | 'wait' | 'problem' | 'optional';
export type ReadyId = 'number' | 'receive' | 'payment' | 'name' | 'template' | 'test';

export interface ReadyStep {
  id: ReadyId;
  state: ReadyState;
  text: string;
  // template: what the button does. create = make the ready-made one; use = it exists, choose it; edit = go to Plantillas.
  action?: 'create' | 'use' | 'edit';
}

export interface ReadyInput {
  appointments: boolean; // "Negocio con citas": the template is the reminder and there is no test order
  number: { ok: boolean; error?: string; status?: string | null; nameStatus?: string | null; name?: string | null; blocked?: string | null; payment?: boolean };
  received: boolean; // a customer's message arrived since the number was connected
  fundingId: string | null; // the WhatsApp account's payment method (null = Meta didn't say or there is none)
  paidSaid: boolean; // the store says it added the card
  // Templates sent since the number was connected, newest first.
  sent: { status: string | null; error: string | null }[];
  needsTemplate: boolean; // false = customers write first and nothing is sent on its own
  template: { chosen: string | null; status: string | null; presetExists: boolean; canChoose: boolean; error?: string } | null;
}

const NAME_OK = ['APPROVED', 'AVAILABLE_WITHOUT_REVIEW'];
const delivered = (s: { status: string | null }) => s.status === 'delivered' || s.status === 'read';

export function readySteps(i: ReadyInput): ReadyStep[] {
  const steps: ReadyStep[] = [];
  const n = i.number;

  steps.push(
    !n.ok
      ? { id: 'number', state: 'problem', text: `Meta respondió: ${n.error || 'sin detalle'}. Si sigue así en unos minutos, desconecta el número y vuelve a conectarlo.` }
      : n.status === 'PENDING'
        ? { id: 'number', state: 'wait', text: 'Meta todavía lo está activando. Vuelve en unos minutos.' }
        : n.status && n.status !== 'CONNECTED'
          ? { id: 'number', state: 'problem', text: `Meta lo tiene en estado ${n.status}: puede limitar o cortar los mensajes. Revísalo en el Administrador de WhatsApp.` }
          : n.blocked
            ? { id: 'number', state: 'problem', text: `Meta no deja enviar mensajes: ${n.blocked}` }
            : { id: 'number', state: 'ok', text: 'Meta lo reconoce y está activo.' },
  );

  steps.push(
    i.received
      ? { id: 'receive', state: 'ok', text: 'Los mensajes de tus clientes llegan a Mensajes.' }
      : { id: 'receive', state: 'todo', text: 'Desde otro celular, escríbele «Hola» a tu número. Este paso se marca solo cuando el mensaje llega a Konnexa.' },
  );

  const lastDelivered = i.sent.findIndex(delivered);
  const lastUnpaid = i.sent.findIndex((s) => s.status === 'failed' && /131042|payment|problema con el pago/i.test(s.error || ''));
  const unpaid = n.payment || (lastUnpaid >= 0 && (lastDelivered < 0 || lastUnpaid < lastDelivered));
  steps.push(
    unpaid
      ? { id: 'payment', state: 'problem', text: 'Meta dice que hay un problema con el pago. Puedes responderles a los clientes, pero no salen las plantillas. Agrega o cambia la tarjeta.' }
      : i.fundingId || i.paidSaid || i.sent.filter(delivered).length >= 3
        ? { id: 'payment', state: 'ok', text: i.fundingId || !i.paidSaid ? 'Tu cuenta de WhatsApp puede pagar las plantillas.' : 'Nos dijiste que ya agregaste la tarjeta. Meta no reporta problemas de pago.' }
        : { id: 'payment', state: 'todo', text: 'Meta cobra las plantillas directamente a tu tarjeta. Sin ella puedes responder, pero las confirmaciones y los avisos no salen. Debe aceptar compras internacionales en línea.' },
  );

  if (n.ok)
    steps.push(
      NAME_OK.includes(n.nameStatus || '')
        ? { id: 'name', state: 'ok', text: n.name ? `Tus clientes ven «${n.name}».` : 'Meta aprobó el nombre.' }
        : n.nameStatus === 'DECLINED' || n.nameStatus === 'EXPIRED'
          ? { id: 'name', state: 'problem', text: `Meta no aprobó ${n.name ? `«${n.name}»` : 'el nombre'}. Usa el nombre real de la tienda, el mismo que aparece en su página web, y vuelve a pedirlo.` }
          : { id: 'name', state: 'wait', text: 'Meta lo está revisando. No tienes que hacer nada; mientras tanto, algunos clientes ven tu número en vez del nombre.' },
    );

  const t = i.template;
  const what = i.appointments ? 'recordatorio de citas' : 'confirmación de pedidos';
  let tpl: ReadyStep;
  if (!t || t.error) tpl = { id: 'template', state: 'wait', text: `No se pudieron consultar tus plantillas${t?.error ? `: ${t.error}` : ''}. Toca «Revisar otra vez».` };
  else if (t.status === 'APPROVED') tpl = { id: 'template', state: 'ok', text: 'Aprobada por Meta.' };
  else if (t.status === 'REJECTED' || t.status === 'PAUSED' || t.status === 'DISABLED')
    tpl = { id: 'template', state: 'problem', text: `Meta ${t.status === 'REJECTED' ? 'rechazó' : t.status === 'PAUSED' ? 'pausó' : 'desactivó'} la plantilla de ${what}. En Plantillas ves el motivo y puedes elegir o crear otra.`, action: 'edit' };
  else if (t.status) tpl = { id: 'template', state: 'wait', text: 'Meta la está revisando. Casi siempre tarda minutos, a veces hasta un día.' };
  else if (!t.canChoose) tpl = { id: 'template', state: 'todo', text: `Falta la plantilla de ${what}.`, action: 'edit' };
  else if (t.presetExists) tpl = { id: 'template', state: 'todo', text: `Ya tienes una plantilla lista de ${what}. Solo falta elegirla.`, action: 'use' };
  else
    tpl = {
      id: 'template',
      state: 'todo',
      text: `${t.chosen && !i.appointments ? `La plantilla «${t.chosen}» no existe en esta cuenta de WhatsApp. ` : ''}Konnexa crea por ti el mensaje de ${what}, con sus botones, y lo envía a revisión de Meta.`,
      action: 'create',
    };
  if (!i.needsTemplate && (tpl.state === 'todo' || (tpl.state === 'problem' && !t?.chosen)))
    tpl = { ...tpl, state: 'optional', text: 'No la necesitas por ahora: en tu tienda el cliente escribe primero. Sirve si después quieres escribirle tú.' };
  steps.push(tpl);

  if (!i.appointments) {
    const last = i.sent[0];
    steps.push(
      lastDelivered >= 0
        ? { id: 'test', state: 'ok', text: 'Ya salió al menos una plantilla y WhatsApp la entregó.' }
        : last?.status === 'failed'
          ? { id: 'test', state: 'problem', text: `El último envío falló: ${last.error || 'sin detalle'}` }
          : last
            ? { id: 'test', state: 'wait', text: 'Enviado. Este paso se marca solo cuando WhatsApp lo entregue.' }
            : tpl.state === 'optional'
              ? { id: 'test', state: 'optional', text: 'Solo si usas plantillas.' }
              : tpl.state === 'ok'
                ? { id: 'test', state: 'todo', text: 'Envía a tu propio celular la confirmación con datos de ejemplo. No cambia ningún pedido.' }
                : { id: 'test', state: 'wait', text: 'Podrás enviarla cuando la plantilla esté aprobada.' },
    );
  }
  return steps;
}

export const readyDone = (s: ReadyStep) => s.state === 'ok' || s.state === 'optional';
// The step to work on now: first what is broken, then what the store has to do.
export const readyNext = (steps: ReadyStep[]) => steps.find((s) => s.state === 'problem') || steps.find((s) => s.state === 'todo') || null;
