// Messages WhatsApp announces without their content: types the API doesn't carry (polls…) and, on numbers also used
// on the phone, "This message is currently unavailable" (131060): Meta often sends the real message seconds later
// with the same id (recordInbound puts it in place).
export const UNREADABLE_TEXT = 'WhatsApp no mostró este mensaje aquí. Si usas el número en el celular, ábrelo allá.';
export const UNREADABLE_TYPES = ['unsupported', 'errors'];
export const isUnreadable = (type?: string | null) => UNREADABLE_TYPES.includes(type || '');
/** Messages saved before this text existed. */
export const readableBody = (s: string) => (s === '[unsupported]' || s === '[errors]' ? UNREADABLE_TEXT : s);
