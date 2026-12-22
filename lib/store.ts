'use client';

import {
  LandingPageConfig,
  OrderItem,
  VoiceAgentSettings,
  VoiceCallTask,
  CRMConversation,
  CRMMessage,
  CRMContact,
  AutomationFlow,
} from './types';
import { ORDERS_PAGE } from './orders-sync';
import {
  DEFAULT_LANDING_PAGES,
  DEFAULT_ORDERS,
  DEFAULT_VOICE_AGENT,
  DEFAULT_CALL_TASKS,
  DEFAULT_CRM_CONTACTS,
  DEFAULT_CRM_CONVERSATIONS,
  DEFAULT_CRM_MESSAGES,
  DEFAULT_AUTOMATIONS,
} from './storage';

const STORAGE_KEYS = {
  LANDINGS: 'logipages_landings',
  ORDERS: 'logipages_orders',
  VOICE_AGENT: 'logipages_voice_agent',
  CALL_TASKS: 'logipages_call_tasks',
  CRM_CONTACTS: 'logipages_crm_contacts',
  CRM_CONVERSATIONS: 'logipages_crm_conversations',
  CRM_MESSAGES: 'logipages_crm_messages',
  AUTOMATIONS: 'logipages_automations',
  GEMINI_API_KEY: 'logipages_gemini_api_key',
  STORE_SETTINGS: 'logipages_store_settings',
};

export interface StoreSettings {
  storeName: string;
  supportPhone: string;
  supportEmail: string;
  currency: string;
  guaranteeDays: number;
  metaPixelId: string;
}

const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: '',
  supportPhone: '',
  supportEmail: '',
  currency: 'COP',
  guaranteeDays: 30,
  metaPixelId: '',
};

function safeGet<T>(key: string, defaultValue: T): T {
  if (typeof window === 'undefined') return defaultValue;
  try {
    const item = localStorage.getItem(key);
    return item ? JSON.parse(item) : defaultValue;
  } catch (err) {
    console.error(`Error reading ${key} from localStorage:`, err);
    return defaultValue;
  }
}

function safeSet<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`Error saving ${key} to localStorage:`, err);
  }
}

// Orders live in memory while the panel is open: a store with thousands doesn't fit in localStorage (about 5 MB).
// Only the newest ones are kept there, to show something at once the next time.
// Without the cloud (local demo) localStorage is the only copy, so everything goes there.
function saveOrders(orders: OrderItem[]): void {
  if (ordersMem) setOrdersCache(orders);
  else safeSet(STORAGE_KEYS.ORDERS, orders);
}
let ordersMem: OrderItem[] | null = null;
export function setOrdersCache(orders: OrderItem[] | null): void {
  ordersMem = orders;
  if (orders) safeSet(STORAGE_KEYS.ORDERS, orders.slice(0, ORDERS_PAGE));
}

export const logiStore = {
  // Landings
  getLandings: (): LandingPageConfig[] => safeGet(STORAGE_KEYS.LANDINGS, DEFAULT_LANDING_PAGES),
  
  getLandingBySlug: (slug: string): LandingPageConfig | undefined => {
    const landings = logiStore.getLandings();
    return landings.find((l) => l.slug === slug || l.id === slug);
  },

  saveLanding: (landing: LandingPageConfig): LandingPageConfig => {
    const landings = logiStore.getLandings();
    const index = landings.findIndex((l) => l.id === landing.id);
    let updated: LandingPageConfig[];
    if (index >= 0) {
      updated = [...landings];
      updated[index] = { ...landing, updatedAt: new Date().toISOString() };
    } else {
      updated = [landing, ...landings];
    }
    safeSet(STORAGE_KEYS.LANDINGS, updated);
    return landing;
  },

  // Like saveLanding, but reports whether the browser had room to store it.
  trySaveLanding: (landing: LandingPageConfig): boolean => {
    if (typeof window === 'undefined') return false;
    const landings = logiStore.getLandings();
    const index = landings.findIndex((l) => l.id === landing.id);
    const next = { ...landing, updatedAt: new Date().toISOString() };
    const updated = index >= 0 ? landings.map((l, i) => (i === index ? next : l)) : [next, ...landings];
    try {
      localStorage.setItem(STORAGE_KEYS.LANDINGS, JSON.stringify(updated));
      return true;
    } catch {
      return false;
    }
  },

  deleteLanding: (id: string): void => {
    const landings = logiStore.getLandings().filter((l) => l.id !== id);
    safeSet(STORAGE_KEYS.LANDINGS, landings);
  },

  // Orders
  getOrders: (): OrderItem[] => ordersMem ?? safeGet(STORAGE_KEYS.ORDERS, DEFAULT_ORDERS),

  createOrder: (orderData: Omit<OrderItem, 'id' | 'orderNumber' | 'createdAt' | 'status'> & Partial<OrderItem>): OrderItem => {
    const orders = logiStore.getOrders();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const newOrder: OrderItem = {
      id: `ord-${Date.now()}`,
      orderNumber: `LP-${randomSuffix}`,
      createdAt: new Date().toISOString(),
      status: 'pending_call',
      ...orderData,
    };
    const updated = [newOrder, ...orders];
    saveOrders(updated);

    // Increment landing order count
    const landings = logiStore.getLandings();
    const landing = landings.find((l) => l.id === newOrder.landingPageId);
    if (landing) {
      landing.ordersCount = (landing.ordersCount || 0) + 1;
      logiStore.saveLanding(landing);
    }

    // Automatically create a Voice Call Task for this order
    const callTask: VoiceCallTask = {
      id: `call-${Date.now()}`,
      orderId: newOrder.id,
      customerName: newOrder.customerName,
      phone: newOrder.phone,
      status: 'pending_call',
      attempts: 0,
      maxAttempts: 3,
      durationSeconds: 0,
      transcript: [],
    };
    const calls = logiStore.getCallTasks();
    safeSet(STORAGE_KEYS.CALL_TASKS, [callTask, ...calls]);

    // Create or link CRM Contact & Conversation
    logiStore.registerCRMInteraction(newOrder);

    return newOrder;
  },

  // Removes orders from this browser's cache (the cloud copy is deleted by lib/cloud.ts first).
  deleteOrders: (ids: string[]): void => {
    const remove = new Set(ids);
    const orders = logiStore.getOrders();
    const gone = orders.filter((o) => remove.has(o.id));
    saveOrders(orders.filter((o) => !remove.has(o.id)));
    safeSet(STORAGE_KEYS.CALL_TASKS, logiStore.getCallTasks().filter((c) => !remove.has(c.orderId)));
    // Local mode counts orders per landing; keep that number in step.
    if (typeof window !== 'undefined' && !(window as any).__lpCloud && gone.length) {
      const landings = logiStore.getLandings().map((l) => {
        const n = gone.filter((o) => o.landingPageId === l.id).length;
        return n && l.ordersCount ? { ...l, ordersCount: Math.max(0, l.ordersCount - n) } : l;
      });
      safeSet(STORAGE_KEYS.LANDINGS, landings);
    }
  },

  // Changes fields of an order in this browser only (the server already has them).
  patchOrderLocal: (orderId: string, patch: Partial<OrderItem>): void => {
    const orders = [...logiStore.getOrders()];
    const index = orders.findIndex((o) => o.id === orderId);
    if (index < 0) return;
    orders[index] = { ...orders[index], ...patch };
    saveOrders(orders);
  },

  updateOrderStatus: (orderId: string, status: OrderItem['status']): void => {
    const orders = [...logiStore.getOrders()];
    const index = orders.findIndex((o) => o.id === orderId);
    if (index >= 0) {
      orders[index] = { ...orders[index], status };
      if (status === 'confirmed_by_voice') {
        orders[index].confirmedAt = new Date().toISOString();
      }
      saveOrders(orders);
      // Mirror to Supabase when the panel runs in cloud mode (flag set by lib/cloud.ts).
      if (typeof window !== 'undefined' && (window as any).__lpCloud) {
        fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        }).catch(() => {});
      }
    }
  },

  // Voice AI
  getVoiceAgent: (): VoiceAgentSettings => safeGet(STORAGE_KEYS.VOICE_AGENT, DEFAULT_VOICE_AGENT),

  saveVoiceAgent: (settings: VoiceAgentSettings): void => {
    safeSet(STORAGE_KEYS.VOICE_AGENT, settings);
  },

  getCallTasks: (): VoiceCallTask[] => safeGet(STORAGE_KEYS.CALL_TASKS, DEFAULT_CALL_TASKS),

  updateCallTask: (task: VoiceCallTask): void => {
    const calls = logiStore.getCallTasks();
    const index = calls.findIndex((c) => c.id === task.id);
    let updated: VoiceCallTask[];
    if (index >= 0) {
      updated = [...calls];
      updated[index] = task;
    } else {
      updated = [task, ...calls];
    }
    safeSet(STORAGE_KEYS.CALL_TASKS, updated);

    // Sync order status
    logiStore.updateOrderStatus(task.orderId, task.status);
  },

  // CRM
  getContacts: (): CRMContact[] => safeGet(STORAGE_KEYS.CRM_CONTACTS, DEFAULT_CRM_CONTACTS),
  
  getConversations: (): CRMConversation[] => safeGet(STORAGE_KEYS.CRM_CONVERSATIONS, DEFAULT_CRM_CONVERSATIONS),

  getMessages: (conversationId: string): CRMMessage[] => {
    const all = safeGet<Record<string, CRMMessage[]>>(STORAGE_KEYS.CRM_MESSAGES, DEFAULT_CRM_MESSAGES);
    return all[conversationId] || [];
  },

  sendMessage: (conversationId: string, text: string, isInternal = false): CRMMessage => {
    const all = safeGet<Record<string, CRMMessage[]>>(STORAGE_KEYS.CRM_MESSAGES, DEFAULT_CRM_MESSAGES);
    const existing = all[conversationId] || [];
    const newMessage: CRMMessage = {
      id: `msg-${Date.now()}`,
      conversationId,
      sender: isInternal ? 'agent' : 'agent',
      senderName: isInternal ? 'Nota de Equipo' : 'Asesor',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'delivered',
      isInternalNote: isInternal,
    };
    all[conversationId] = [...existing, newMessage];
    safeSet(STORAGE_KEYS.CRM_MESSAGES, all);

    // Update conversation lastMessage
    const convs = logiStore.getConversations();
    const cIdx = convs.findIndex((c) => c.id === conversationId);
    if (cIdx >= 0) {
      convs[cIdx].lastMessage = isInternal ? `[Nota] ${text}` : text;
      convs[cIdx].lastMessageAt = 'Ahora';
      safeSet(STORAGE_KEYS.CRM_CONVERSATIONS, [...convs]);
    }

    return newMessage;
  },

  updateConversation: (id: string, updates: Partial<CRMConversation>): CRMConversation | undefined => {
    const convs = logiStore.getConversations();
    const index = convs.findIndex((c) => c.id === id);
    if (index >= 0) {
      convs[index] = { ...convs[index], ...updates };
      safeSet(STORAGE_KEYS.CRM_CONVERSATIONS, [...convs]);
      return convs[index];
    }
    return undefined;
  },

  updateContact: (id: string, updates: Partial<CRMContact>): CRMContact | undefined => {
    const contacts = logiStore.getContacts();
    const index = contacts.findIndex((c) => c.id === id);
    if (index >= 0) {
      contacts[index] = { ...contacts[index], ...updates };
      safeSet(STORAGE_KEYS.CRM_CONTACTS, [...contacts]);
      return contacts[index];
    }
    return undefined;
  },

  addContactTag: (contactId: string, tag: string): void => {
    const contacts = logiStore.getContacts();
    const contact = contacts.find((c) => c.id === contactId);
    if (contact && !contact.tags.includes(tag)) {
      contact.tags.push(tag);
      safeSet(STORAGE_KEYS.CRM_CONTACTS, [...contacts]);
    }
  },

  removeContactTag: (contactId: string, tag: string): void => {
    const contacts = logiStore.getContacts();
    const contact = contacts.find((c) => c.id === contactId);
    if (contact) {
      contact.tags = contact.tags.filter((t) => t !== tag);
      safeSet(STORAGE_KEYS.CRM_CONTACTS, [...contacts]);
    }
  },

  addContactNote: (contactId: string, note: string): void => {
    const contacts = logiStore.getContacts();
    const contact = contacts.find((c) => c.id === contactId);
    if (contact) {
      contact.internalNotes = [note, ...(contact.internalNotes || [])];
      safeSet(STORAGE_KEYS.CRM_CONTACTS, [...contacts]);
    }
  },

  registerCRMInteraction: (order: OrderItem) => {
    const convs = logiStore.getConversations();
    const convId = `conv-order-${order.id}`;
    const newConv: CRMConversation = {
      id: convId,
      contactId: `ct-${order.phone.replace(/\D/g, '')}`,
      contactName: order.customerName,
      contactPhone: order.phone,
      channel: 'whatsapp',
      status: 'open',
      assignedAgent: 'Asistente IA',
      lastMessage: `Nuevo pedido ${order.orderNumber} por $${order.totalAmount.toLocaleString()} recibido`,
      lastMessageAt: 'Ahora',
      unreadCount: 1,
      tags: ['Nuevo Pedido', 'WhatsApp Aut.'],
      linkedOrderId: order.id,
    };
    safeSet(STORAGE_KEYS.CRM_CONVERSATIONS, [newConv, ...convs]);

    const all = safeGet<Record<string, CRMMessage[]>>(STORAGE_KEYS.CRM_MESSAGES, DEFAULT_CRM_MESSAGES);
    all[convId] = [
      {
        id: `m-init-${order.id}`,
        conversationId: convId,
        sender: 'bot',
        senderName: 'Asistente IA',
        text: `Hola ${order.customerName}, hemos recibido tu pedido #${order.orderNumber} de ${order.productName} (${order.comboName}) con entrega en ${order.city}. Tu agente virtual te llamará en breve para confirmar el despacho.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: 'delivered',
      },
    ];
    safeSet(STORAGE_KEYS.CRM_MESSAGES, all);
  },

  // Automations
  getAutomations: (): AutomationFlow[] => safeGet(STORAGE_KEYS.AUTOMATIONS, DEFAULT_AUTOMATIONS),

  toggleAutomation: (id: string): void => {
    const flows = logiStore.getAutomations();
    const flow = flows.find((f) => f.id === id);
    if (flow) {
      flow.isActive = !flow.isActive;
      safeSet(STORAGE_KEYS.AUTOMATIONS, [...flows]);
    }
  },

  saveAutomation: (flow: AutomationFlow): void => {
    const flows = logiStore.getAutomations();
    const idx = flows.findIndex((f) => f.id === flow.id);
    let updated: AutomationFlow[];
    if (idx >= 0) {
      updated = [...flows];
      updated[idx] = flow;
    } else {
      updated = [flow, ...flows];
    }
    safeSet(STORAGE_KEYS.AUTOMATIONS, updated);
  },

  // Removes the old demo records (fake landings, orders, chats, calls) that earlier
  // versions saved in the browser. Runs once; real data is never touched.
  purgeDemoData: (): void => {
    if (typeof window === 'undefined') return;
    const FLAG = 'logipages_demo_purged_v1';
    if (localStorage.getItem(FLAG)) return;
    const demo = {
      landings: ['lp-titan-pro-01'],
      orders: ['ord-1001', 'ord-1002', 'ord-1003', 'ord-1004'],
      calls: ['call-1001', 'call-1003'],
      contacts: ['ct-1', 'ct-2', 'ct-3'],
      conversations: ['conv-1', 'conv-2', 'conv-3'],
    };
    const filterKey = (key: string, ids: string[], field = 'id') => {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      try {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) localStorage.setItem(key, JSON.stringify(list.filter((x: any) => !ids.includes(x?.[field]))));
      } catch {
        // ignore corrupted entries
      }
    };
    filterKey(STORAGE_KEYS.LANDINGS, demo.landings);
    filterKey(STORAGE_KEYS.ORDERS, demo.orders);
    filterKey(STORAGE_KEYS.CALL_TASKS, demo.calls);
    filterKey(STORAGE_KEYS.CALL_TASKS, demo.orders, 'orderId');
    filterKey(STORAGE_KEYS.CRM_CONTACTS, demo.contacts);
    filterKey(STORAGE_KEYS.CRM_CONVERSATIONS, demo.conversations);
    try {
      const msgs = JSON.parse(localStorage.getItem(STORAGE_KEYS.CRM_MESSAGES) || 'null');
      if (msgs && typeof msgs === 'object') {
        demo.conversations.forEach((id) => delete msgs[id]);
        localStorage.setItem(STORAGE_KEYS.CRM_MESSAGES, JSON.stringify(msgs));
      }
    } catch {
      // ignore
    }
    // Demo automations come back as inactive templates with no fake execution counts.
    try {
      const flows = JSON.parse(localStorage.getItem(STORAGE_KEYS.AUTOMATIONS) || 'null');
      if (Array.isArray(flows)) {
        const defaults = Object.fromEntries(DEFAULT_AUTOMATIONS.map((f) => [f.id, f]));
        localStorage.setItem(STORAGE_KEYS.AUTOMATIONS, JSON.stringify(flows.map((f: any) => defaults[f.id] || f)));
      }
    } catch {
      // ignore
    }
    // Voice agent: drop the made-up phone numbers.
    try {
      const va = JSON.parse(localStorage.getItem(STORAGE_KEYS.VOICE_AGENT) || 'null');
      if (va && va.phoneNumber === '+57 601 794 8800') {
        localStorage.setItem(STORAGE_KEYS.VOICE_AGENT, JSON.stringify({ ...va, phoneNumber: '', operatorTransferPhone: '', isActive: false }));
      }
    } catch {
      // ignore
    }
    localStorage.setItem(FLAG, new Date().toISOString());
  },

  // Store settings (brand name, support contact, defaults for new landings)
  getStoreSettings: (): StoreSettings => ({ ...DEFAULT_STORE_SETTINGS, ...safeGet(STORAGE_KEYS.STORE_SETTINGS, {}) }),

  saveStoreSettings: (settings: StoreSettings): void => {
    safeSet(STORAGE_KEYS.STORE_SETTINGS, settings);
  },

  // Gemini API Key
  getGeminiApiKey: (): string => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem(STORAGE_KEYS.GEMINI_API_KEY) || '';
    } catch {
      return '';
    }
  },

  saveGeminiApiKey: (key: string): void => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEYS.GEMINI_API_KEY, key.trim());
    } catch (err) {
      console.error('Error saving Gemini API key:', err);
    }
  },
};
