// Searching orders and chats from any page (GET /api/search), and opening what was found.
export interface OrderHit {
  id: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  customerName: string;
  phone: string;
  city: string;
  productName: string;
  trackingNumber: string;
  totalAmount: number;
}
export interface ChatHit {
  id: string;
  name: string | null;
  lastMessage: string | null;
  at: string | null;
}

// Fired when the page the link points to is already open: it reads its address again.
export const OPEN_LINK_EVENT = 'kx:open-link';
export const orderLink = (id: string, org?: string | null) => `/orders?pedido=${encodeURIComponent(id)}${org ? `&org=${encodeURIComponent(org)}` : ''}`;
export const chatLink = (id: string, org?: string | null) => `/crm?c=${encodeURIComponent(id)}${org ? `&org=${encodeURIComponent(org)}` : ''}`;

export const plainText = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// What was typed, ready to look up. Only digits, spaces and phone signs = a phone, an order number or a guide.
export function parseSearch(raw: string) {
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, 60).replace(/^#\s*/, '');
  let digits = /^[+\d\s().-]+$/.test(text) ? text.replace(/\D/g, '') : '';
  if (digits.length === 12 && digits.startsWith('57')) digits = digits.slice(2); // +57 300… is saved with or without the 57
  return { text, digits, valid: text.length >= 3 && /[a-z0-9]{2}/.test(plainText(text)) };
}
