'use client';

// Mensajes: one inbox for one or several stores (WhatsApp, Messenger, Instagram), via /api/whatsapp/*. Polls every 10 s.
// Chats that need a person come first; the four cards on top (Necesitan tu ayuda, Retoma, IA trabajando, Atendiendo) filter the list.
import { explainWaError } from '@/lib/wa-errors';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Skeleton } from '@/components/layout/Loading';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  BellOff,
  Bot,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  FileText,
  Filter as FilterIcon,
  Hand,
  Loader2,
  Maximize2,
  Megaphone,
  MessageSquare,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  User,
  UserRound,
  X,
  Zap,
  PanelRight,
  Pencil,
} from 'lucide-react';
import NewOrderModal from '@/components/orders/NewOrderModal';
import EmojiPicker from './EmojiPicker';
import TemplatePicker from './TemplatePicker';
import ChatAttach from '@/components/crm/ChatAttach';
import MediaLightbox from '@/components/crm/MediaLightbox';
import ProductPhotos from '@/components/crm/ProductPhotos';
import { isCloud } from '@/lib/cloud';
import type { OrderSummary, WaConversation, WaMessage } from '@/lib/server/wa-store';
import { fillQuickReply, waitsForReply, type Agent, type CrmTag, type QuickReply } from '@/lib/crm';
import { AssignPicker, AutoTagBox, QuickReplyManager, QuickReplyMenu, TagChip, TagManager, TagPicker, crmApi, matchReplies } from '@/components/crm/CrmParts';
import TeamManager from '@/components/crm/TeamManager';
import { ORDER_STATUS_NAME } from '@/lib/order-status';
import { OPEN_LINK_EVENT } from '@/lib/global-search';
import StorePicker, { useInboxStores } from '@/components/crm/StorePicker';
import { CHANNEL_LABEL, CHAT_ID_RE, chatChannel, isSocialChat, type ChatChannel } from '@/lib/social';
import { PushAlertsBell, PushAlertsRow } from '@/components/layout/PushAlerts';
import { type OrderAction } from '@/components/crm/OrderPanel';
import { CustomerPanel, type PanelTab } from '@/components/crm/CustomerPanel';
import { SOUND_EVENT, UNREAD_REFRESH_EVENT, playMessageSound, setSoundOn, soundOn } from '@/lib/notify';
import { chatOrgHeaders, setChatOrg, storeColor, withChatOrg } from '@/lib/inbox-stores';
import { ago, RETAKE_AFTER_MS } from '@/lib/home';
import { readableBody } from '@/lib/wa-unreadable';
import { todayCo } from '@/components/ads/DateRangePicker';
import { OriginBadge } from '@/components/orders/OriginBadge';
import CallButton from '@/components/calls/CallButton';

type BotState = { paused: boolean; reason: string | null; note: string | null; at?: string | null } | null;
type Conversation = WaConversation & {
  order: OrderSummary | null;
  cart?: { status: string; product: string; total: number; at: string } | null; // Shopify abandoned cart we wrote about
  tags?: string[];
  assignee?: string | null;
  bot?: BotState;
  followUpAt?: string | null; // the AI's automatic follow-up really went out
  doneAt?: string | null; // a person marked the customer's last message as needing no reply
  ad?: {
    id: string;
    headline: string | null;
    body: string | null;
    url: string | null;
    thumb: string | null;
    at: string;
    via?: 'chat' | 'order'; // clicked a WhatsApp ad, or ordered on a landing from an ad
    name?: string | null; // the ad's name in Meta Ads (when the ad account is connected)
    campaign?: string | null;
    adset?: string | null;
    preview?: string | null;
  } | null;
  org: string; // store ('' = the session's store when the store list isn't available)
  key: string; // org|id: the same customer can write to two stores
};
interface BotInfo {
  enabled: boolean;
  mode: 'always' | 'away';
  name: string;
}
interface WaStatus {
  sending: boolean;
  confirmTemplate: boolean;
  webhook: boolean;
  missing: string[];
}
interface StoreData {
  id: string;
  name: string;
  tags: CrmTag[];
  agents: Agent[];
  bot: BotInfo | null;
  wa: WaStatus | null;
  me: { agentId: string | null; restricted: boolean; role: string | null } | null;
  social: { messenger: boolean; instagram: boolean };
  error?: string;
}

type Focus = 'all' | 'help' | 'retake' | 'ai' | 'attending';
type Adv = '' | 'unread' | 'unanswered' | 'pending' | 'confirmed' | 'cart' | 'shopify' | 'mine' | 'unassigned';
type Period = 'hour' | 'today' | 'yesterday' | '7d' | '30d' | 'all' | 'custom';

const ME_KEY = 'lp_agent'; // who is using this browser (for "Míos"), when the account isn't linked to a team person
const PENDING_ORDER = ['pending_call', 'retry_scheduled', 'needs_review', 'unanswered', 'calling'];
const POLL_MS = 10_000;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const PERIODS: { id: Period; label: string }[] = [
  { id: 'hour', label: 'Última hora' },
  { id: 'today', label: 'Hoy' },
  { id: 'yesterday', label: 'Ayer' },
  { id: '7d', label: '7 días' },
  { id: '30d', label: '30 días' },
  { id: 'all', label: 'Todo' },
];
const ADV: { id: Adv; label: string }[] = [
  { id: '', label: 'Todos' },
  { id: 'unread', label: 'Sin leer' },
  { id: 'unanswered', label: 'Sin responder' },
  { id: 'pending', label: 'Pedido pendiente' },
  { id: 'confirmed', label: 'Pedido confirmado' },
  { id: 'cart', label: '🛒 Carritos abandonados' },
  { id: 'shopify', label: 'Pedidos de Shopify' },
  { id: 'mine', label: 'Míos' },
  { id: 'unassigned', label: 'Sin asignar' },
];

const ms = (iso?: string | null) => (iso ? new Date(iso).getTime() : NaN);
// The customer wrote last and nobody has answered yet.
// The customer wrote last and needs an answer (a closing "ok gracias" or a chat marked "No necesita respuesta" doesn't).
const isUnanswered = (c: Conversation) => waitsForReply(c);
// The AI handed it to a person (or hit its daily limit) and nobody has taken it.
const needsHelp = (c: Conversation) => Boolean(c.bot?.paused && (c.bot.reason === 'handoff' || c.bot.reason === 'limit'));
// It waits because the customer asked to change the order's data (not because the AI gave up).
const isDataChange = (c: Conversation) => /^(Quiere cambiar datos|Ya cambió los datos) del pedido /.test(c.bot?.note || '');
// The AI answered last, the customer has been quiet 2 h, no order, and there's still time inside the 24 h window.
const isRetake = (c: Conversation, now: number) => {
  if (c.order || c.bot?.paused || !c.last_inbound_at || !c.last_message_at || c.last_message_at <= c.last_inbound_at) return false;
  const quiet = now - ms(c.last_inbound_at);
  return quiet >= RETAKE_AFTER_MS && quiet < WINDOW_MS;
};
const aiWorking = (c: Conversation, now: number, botOn: boolean) => botOn && !c.bot?.paused && Boolean(c.last_inbound_at) && now - ms(c.last_inbound_at) < WINDOW_MS && !isRetake(c, now);
// Last message in the chat, from either side (what WhatsApp sorts by).
const lastActivity = (c: Conversation) => [c.last_message_at, c.last_inbound_at].filter(Boolean).sort().pop() || '';
const ORDER_KEY = 'konnexa_inbox_order';
const isAttending = (c: Conversation) => Boolean(c.bot?.paused && c.bot.reason === 'human');
const keyOf = (org: string, id: string) => `${org}|${id}`;
const splitKey = (k: string) => {
  const i = k.indexOf('|');
  return { org: k.slice(0, i), id: k.slice(i + 1) };
};

const ymdCo = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const daysAgo = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - n * 86400000));
function inPeriod(c: Conversation, p: Period, since: string, until: string, now: number) {
  if (p === 'all') return true;
  const at = c.last_message_at || c.created_at;
  if (!at) return false;
  if (p === 'hour') return now - ms(at) <= 3600_000;
  const d = ymdCo(at);
  if (p === 'today') return d === todayCo();
  if (p === 'yesterday') return d === daysAgo(1);
  if (p === '7d') return d >= daysAgo(6);
  if (p === '30d') return d >= daysAgo(29);
  return (!since || d >= since) && (!until || d <= until);
}

function WhatsAppIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0012.04 2zm.01 1.67c4.55 0 8.24 3.7 8.24 8.24 0 2.2-.86 4.28-2.42 5.84a8.17 8.17 0 01-5.83 2.41c-1.47 0-2.92-.39-4.18-1.14l-.3-.18-3.11.82.83-3.03-.2-.31a8.192 8.192 0 01-1.26-4.41c0-4.54 3.7-8.24 8.23-8.24zm4.52 11.66c-.25-.13-1.47-.72-1.7-.81-.23-.08-.39-.13-.56.13-.17.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.13-1.06-.39-2.02-1.25-.75-.67-1.26-1.5-1.41-1.75-.15-.25-.02-.39.11-.51.11-.11.25-.29.37-.44.12-.14.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.13-.56-1.34-.76-1.84-.2-.49-.4-.42-.56-.43h-.47c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.1 0 1.24.9 2.44 1.03 2.61.13.17 1.78 2.71 4.3 3.8 2.53 1.09 2.53.73 2.99.69.45-.04 1.47-.6 1.68-1.18.21-.58.21-1.07.15-1.18-.06-.11-.23-.17-.48-.3z" />
    </svg>
  );
}

// Small mark of where the chat comes from (on the avatar and in the header).
function ChannelMark({ id, className = '' }: { id: string; className?: string }) {
  const ch = chatChannel(id);
  if (ch === 'messenger')
    return (
      <span title="Messenger" className={`inline-flex items-center justify-center rounded-full bg-gradient-to-br from-[#00B2FF] to-[#006AFF] text-white ${className}`}>
        <svg viewBox="0 0 24 24" className="w-[70%] h-[70%]" fill="currentColor" aria-hidden>
          <path d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.15.26.35.27.57l.05 1.78c.02.57.6.94 1.12.71l1.98-.87c.17-.08.36-.09.53-.04.91.25 1.88.38 2.91.38 5.64 0 10-4.13 10-9.7S17.64 2 12 2zm6 7.46l-2.94 4.66c-.47.74-1.47.93-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63l2.94-4.66c.47-.74 1.47-.93 2.17-.4l2.34 1.75a.6.6 0 0 0 .72 0l3.16-2.4c.42-.32.97.18.69.63z" />
        </svg>
      </span>
    );
  if (ch === 'instagram')
    return (
      <span title="Instagram" className={`inline-flex items-center justify-center rounded-full bg-gradient-to-tr from-[#FEDA75] via-[#D62976] to-[#4F5BD5] text-white ${className}`}>
        <svg viewBox="0 0 24 24" className="w-[65%] h-[65%]" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
        </svg>
      </span>
    );
  return (
    <span title="WhatsApp" className={`inline-flex items-center justify-center rounded-full bg-[#25D366] text-white ${className}`}>
      <WhatsAppIcon className="w-[65%] h-[65%]" />
    </span>
  );
}

const ORDER_STATUS: Record<string, { label: string; cls: string }> = {
  pending_call: { label: ORDER_STATUS_NAME.pending_call, cls: 'bg-amber-50 text-amber-700 ring-amber-600/15' },
  retry_scheduled: { label: ORDER_STATUS_NAME.retry_scheduled, cls: 'bg-amber-50 text-amber-700 ring-amber-600/15' },
  needs_review: { label: ORDER_STATUS_NAME.needs_review, cls: 'bg-blue-50 text-blue-700 ring-blue-600/15' },
  unanswered: { label: ORDER_STATUS_NAME.unanswered, cls: 'bg-orange-50 text-orange-700 ring-orange-600/15' },
  calling: { label: ORDER_STATUS_NAME.calling, cls: 'bg-violet-50 text-violet-700 ring-violet-600/15' },
  confirmed_by_voice: { label: ORDER_STATUS_NAME.confirmed_by_voice, cls: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15' },
  cancelled: { label: ORDER_STATUS_NAME.cancelled, cls: 'bg-slate-100 text-slate-600 ring-slate-500/15' },
  duplicate: { label: ORDER_STATUS_NAME.duplicate, cls: 'bg-slate-100 text-slate-500 ring-slate-500/15' },
  no_coverage: { label: ORDER_STATUS_NAME.no_coverage, cls: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-600/15' },
  shipped: { label: ORDER_STATUS_NAME.shipped, cls: 'bg-sky-50 text-sky-700 ring-sky-600/15' },
  admitted: { label: ORDER_STATUS_NAME.admitted, cls: 'bg-cyan-50 text-cyan-800 ring-cyan-600/20' },
  delivered: { label: ORDER_STATUS_NAME.delivered, cls: 'bg-green-50 text-green-700 ring-green-600/15' },
  returned: { label: ORDER_STATUS_NAME.returned, cls: 'bg-orange-50 text-orange-700 ring-orange-600/15' },
};

// The name a status shows with ("Pendiente" covers both waiting statuses).
const statusName = (status: string) => ORDER_STATUS[status]?.label || status;

const money = (v: number) => `$${(v || 0).toLocaleString('es-CO')}`;
// "[image] hola" → "📷 Foto: hola" in the chat list.
const MEDIA_LABEL: Record<string, string> = { image: '📷 Foto', audio: '🎤 Nota de voz', video: '🎬 Video', document: '📄 Documento', sticker: '🙂 Sticker' };
const preview = (t: string | null) => {
  if (t === '[location]') return '📍 Ubicación';
  const loc = /^(📍 Ubicación[^·]*)·\s*https?:\/\/\S+$/.exec(t || '');
  if (loc) return loc[1].trim();
  const m = /^\[(image|audio|video|document|sticker)\]\s*(.*)$/.exec(t || '');
  return m ? `${MEDIA_LABEL[m[1]]}${m[2] ? `: ${m[2]}` : ''}` : t || '';
};
const phoneLabel = (p: string) => (isSocialChat(p) ? CHANNEL_LABEL[chatChannel(p)] : `+${p}`);

function timeLabel(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('es-CO', { day: '2-digit', month: 'short' });
}

async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { code: data.code });
  return data;
}

// A tag that says the same as the order chip next to it (e.g. "Confirmado") is not shown twice.
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const sameAsOrder = (tagName: string | undefined, orderStatus: string | undefined) =>
  Boolean(tagName && orderStatus && ORDER_STATUS[orderStatus] && norm(ORDER_STATUS[orderStatus].label) === norm(tagName));

function OrderChip({ status }: { status: string }) {
  const s = ORDER_STATUS[status] || { label: status, cls: 'bg-slate-100 text-slate-600 ring-slate-500/15' };
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ring-1 ring-inset ${s.cls}`}>{s.label}</span>;
}

function StoreChip({ name, id }: { name: string; id: string }) {
  return <span title="Tienda" className={`inline-flex items-center max-w-[160px] px-2 py-0.5 rounded-md text-[11px] font-medium ${storeColor(id)}`}><span className="truncate">🏪 {name}</span></span>;
}

// Marks the searched word (accents and capitals don't matter).
function Highlight({ text, q }: { text: string; q: string }) {
  const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const i = q ? plain(text).indexOf(plain(q)) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-amber-200/70 text-slate-900 rounded px-0.5">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

const adName = (ad: NonNullable<Conversation['ad']>) => ad.name || ad.headline || `Anuncio ${ad.id}`;
function AdChip({ ad }: { ad: NonNullable<Conversation['ad']> }) {
  const label = adName(ad);
  return (
    <span className="inline-flex items-center gap-1 max-w-[180px] text-[11px] font-medium text-sky-800 bg-sky-50 border border-sky-200 rounded-full px-2 py-0.5" title={`Llegó por el anuncio: ${label}${ad.campaign ? ` · ${ad.campaign}` : ''}`}>
      <Megaphone className="w-3 h-3 shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  );
}

// Under the chat header: which ad brought this customer, with its picture, campaign and a link to the real ad.
function AdBanner({ ad }: { ad: NonNullable<Conversation['ad']> }) {
  const [imgOk, setImgOk] = useState(true);
  const link = ad.preview || ad.url;
  return (
    <div className="px-3 sm:px-4 py-2 border-b border-sky-100 bg-sky-50/60 flex items-center gap-3 text-[12px] text-sky-950">
      {ad.thumb && imgOk ? (
        <img src={ad.thumb} alt="" onError={() => setImgOk(false)} className="w-10 h-10 rounded-lg object-cover shrink-0 border border-sky-100" />
      ) : (
        <span className="w-10 h-10 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
          <Megaphone className="w-4 h-4" />
        </span>
      )}
      <div className="flex-1 min-w-0">
        <p className="truncate">
          {ad.via === 'order' ? 'Hizo un pedido desde el anuncio' : 'Llegó por el anuncio'} <strong>{adName(ad)}</strong>
        </p>
        <p className="truncate text-sky-900/70">
          {[ad.campaign, ad.adset].filter(Boolean).join(' · ') || (ad.name ? '' : 'Conecta Meta Ads en Integraciones para ver el nombre y la campaña.')}
          {ad.at && <span> · {new Date(ad.at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' }).replace('.', '')}</span>}
        </p>
      </div>
      {link && (
        <a href={link} target="_blank" rel="noreferrer" className="h-8 px-2.5 rounded-lg bg-white border border-sky-200 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 inline-flex items-center shrink-0">
          Ver anuncio
        </a>
      )}
    </div>
  );
}

function Ticks({ m }: { m: WaMessage }) {
  if (m.direction !== 'out') return null;
  if (m.status === 'failed') return <AlertCircle className="w-3.5 h-3.5 text-red-500" />;
  if (m.status === 'read') return <CheckCheck className="w-3.5 h-3.5 text-sky-500" />;
  if (m.status === 'delivered') return <CheckCheck className="w-3.5 h-3.5 text-slate-400" />;
  if (m.status === 'sent') return <Check className="w-3.5 h-3.5 text-slate-400" />;
  return <Clock className="w-3.5 h-3.5 text-slate-300" />;
}

// Photo, voice note, video, document or sticker (streamed through /api/whatsapp/media, from the chat's store).
// A location the customer shared: where it is and a link to open it in Google Maps (or copy it for the order).
function LocationView({ l }: { l: NonNullable<WaMessage['location']> }) {
  const [copied, setCopied] = useState(false);
  const url = `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`;
  const place = [l.name, l.address].filter(Boolean).join(', ');
  return (
    <div className="w-60 max-w-full rounded-xl border border-slate-200 bg-white overflow-hidden">
      <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 px-3 py-2.5 bg-emerald-50 hover:bg-emerald-100">
        <span className="w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 text-base">📍</span>
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-slate-900">Ubicación compartida</span>
          <span className="block text-[11px] text-slate-500 truncate">{place || `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}`}</span>
        </span>
      </a>
      <div className="flex text-[12px] font-semibold border-t border-slate-100">
        <a href={url} target="_blank" rel="noopener noreferrer" className="flex-1 text-center py-2 text-emerald-700 hover:bg-slate-50">
          Abrir en Google Maps
        </a>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(url).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }).catch(() => {});
          }}
          className="px-3 py-2 text-slate-600 border-l border-slate-100 hover:bg-slate-50"
        >
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
    </div>
  );
}

function MediaView({ m }: { m: WaMessage }) {
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const media = m.media!;
  const src = media.url || withChatOrg(`/api/whatsapp/media/${media.id}`);
  const saveAs = (name: string) => media.url || withChatOrg(`/api/whatsapp/media/${media.id}?name=${encodeURIComponent(media.filename || name)}`);
  if (failed) return <p className="text-xs text-slate-500 italic">El archivo ya no está disponible en WhatsApp (solo lo garantiza 7 días).</p>;
  if (media.kind === 'image' || media.kind === 'sticker')
    return (
      <>
        <button type="button" onClick={() => setOpen(true)} className="block cursor-zoom-in" aria-label="Ver foto en grande">
          <img src={src} alt={media.caption || (m.direction === 'out' ? 'Foto enviada' : 'Foto del cliente')} onError={() => setFailed(true)} className={`rounded-xl ${media.kind === 'sticker' ? 'w-28 h-28 object-contain' : 'max-h-72 w-auto max-w-full object-cover'}`} />
        </button>
        {open && <MediaLightbox item={{ kind: 'image', src, download: saveAs('foto.jpg'), caption: media.caption }} onClose={close} />}
      </>
    );
  if (media.kind === 'audio') {
    // iPhone (and old Safari) can't play WhatsApp's OGG/Opus: ask for an MP3 copy.
    const asMp3 = !media.url && typeof document !== 'undefined' && !document.createElement('audio').canPlayType('audio/ogg; codecs=opus');
    const audioSrc = asMp3 ? withChatOrg(`/api/whatsapp/media/${media.id}?as=mp3`) : src;
    return <audio controls preload="metadata" src={audioSrc} onError={() => setFailed(true)} className="w-64 max-w-full h-10" />;
  }
  if (media.kind === 'video')
    return (
      <div className="relative inline-block">
        <video controls preload="metadata" playsInline src={src} onError={() => setFailed(true)} className="rounded-xl max-h-72 max-w-full" />
        <button type="button" onClick={() => setOpen(true)} aria-label="Ver video en grande" title="Ver en grande" className="absolute top-2 right-2 rounded-full bg-black/55 p-1.5 text-white hover:bg-black/75">
          <Maximize2 className="w-4 h-4" />
        </button>
        {open && <MediaLightbox item={{ kind: 'video', src, download: saveAs('video.mp4'), caption: media.caption }} onClose={close} />}
      </div>
    );
  const name = media.filename || 'documento';
  return (
    <a href={media.url ? src : withChatOrg(`/api/whatsapp/media/${media.id}?name=${encodeURIComponent(name)}`)} target={media.url ? '_blank' : undefined} rel="noreferrer" className="flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 hover:bg-slate-100">
      <FileText className="w-5 h-5 text-slate-500 shrink-0" />
      <span className="text-[13px] text-slate-800 truncate">{name}</span>
      <span className="text-[11px] font-semibold text-slate-500 shrink-0">Descargar</span>
    </a>
  );
}

// WhatsApp's free 24-hour reply window, counted from the customer's last message.
function windowLeft(lastInboundAt: string | null | undefined, now: number) {
  return lastInboundAt ? WINDOW_MS - (now - new Date(lastInboundAt).getTime()) : -1;
}
function WindowChip({ left }: { left: number }) {
  const title = 'WhatsApp deja escribir gratis durante 24 horas después del último mensaje del cliente. Después solo se puede usar una plantilla aprobada.';
  if (left <= 0)
    return (
      <span title={title} className="inline-flex items-center gap-1.5 whitespace-nowrap h-8 px-3 rounded-full text-[12px] font-medium bg-slate-100 text-slate-500">
        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> Ventana cerrada
      </span>
    );
  const h = Math.floor(left / 3600000);
  const m = Math.floor((left % 3600000) / 60000);
  const urgent = left < 2 * 3600000;
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 whitespace-nowrap h-8 px-3 rounded-full text-[12px] font-medium ${urgent ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-blue-700'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${urgent ? 'bg-amber-500' : 'bg-blue-600'}`} /> Ventana: {h ? `${h}h ${m}m` : `${m} min`}
    </span>
  );
}

// What the chat is, in one line (list and thread header).
function chatStatus(c: Conversation, now: number, botOn: boolean, assigneeName: string | null) {
  if (needsHelp(c)) return { label: 'Necesita tu ayuda', cls: 'text-amber-700', Icon: AlertTriangle };
  if (isRetake(c, now)) return c.followUpAt ? { label: 'Seguimiento enviado', cls: 'text-violet-700', Icon: Clock } : { label: 'Por retomar', cls: 'text-violet-700', Icon: Clock };
  if (isUnanswered(c) && (!botOn || c.bot?.paused)) return { label: 'Espera respuesta', cls: 'text-red-600', Icon: Clock };
  if (isAttending(c)) return { label: assigneeName ? `Atiende ${assigneeName}` : 'Atendiendo', cls: 'text-emerald-700', Icon: UserRound };
  if (aiWorking(c, now, botOn)) return { label: 'IA atendiendo', cls: 'text-violet-700', Icon: Bot };
  return null;
}

function reasonText(c: Conversation) {
  if (needsHelp(c)) return c.bot?.reason === 'limit' ? 'La IA llegó a su límite de respuestas del día con este cliente.' : c.bot?.note || 'La IA pidió una persona.';
  return preview(readableBody(c.last_message || ''));
}

// "Qué hacer" for the open chat.
function Guide({ c, now, botOn, botName, busy, onBot, onDone, onSolved }: { c: Conversation; now: number; botOn: boolean; botName: string; busy: boolean; onBot: (pause: boolean) => void; onSolved: () => void; onDone: (done: boolean) => void }) {
  const left = windowLeft(c.last_inbound_at, now);
  let tone = 'bg-slate-50 border-slate-200 text-slate-700';
  let title = 'Nada pendiente';
  let steps: string[] = ['Este chat no necesita nada por ahora.'];
  let waiting = false;
  if (needsHelp(c)) {
    tone = 'bg-amber-50 border-amber-200 text-amber-900';
    title = 'Necesita tu ayuda';
    steps = [
      c.bot?.reason === 'limit' ? 'La IA llegó a su límite de respuestas del día con este cliente.' : isDataChange(c) ? `${(c.bot?.note || '').replace(/\.+$/, '')}.` : `La IA pidió una persona: ${(c.bot?.note || 'no supo seguir sola').replace(/\.+$/, '')}.`,
      isUnanswered(c) && c.last_inbound_at ? `El cliente lleva ${ago(c.last_inbound_at, now)} esperando. Respóndele tú.` : 'Revisa la conversación y responde tú. Si ya está resuelto, toca «Ya está resuelto».',
      botOn ? `Cuando quede resuelto, devuélvelo a ${botName}.` : '',
    ];
  } else if (isRetake(c, now)) {
    tone = 'bg-violet-50 border-violet-200 text-violet-900';
    title = c.followUpAt ? 'Seguimiento enviado, sin respuesta' : 'Por retomar';
    steps = c.followUpAt
      ? [`La IA le escribió un seguimiento hace ${ago(c.followUpAt, now)} y el cliente no ha respondido.`, 'Si quieres insistir, escríbele tú.']
      : [`La IA contestó hace ${ago(c.last_message_at, now)} y el cliente no volvió a escribir. Todavía nadie le ha hecho seguimiento.`, 'Escríbele para cerrar la venta: pregúntale si le quedó alguna duda.'];
  } else if (isUnanswered(c) && (!botOn || c.bot?.paused)) {
    tone = 'bg-red-50 border-red-200 text-red-900';
    title = 'El cliente espera respuesta';
    steps = [`Escribió hace ${ago(c.last_inbound_at, now)} y nadie le ha contestado.`.replace('hace ahora', 'ahora'), 'Si solo fue un «ok» o «gracias» y no hay nada que contestar, toca «No necesita respuesta».'];
    waiting = true;
  } else if (isAttending(c)) {
    tone = 'bg-emerald-50 border-emerald-200 text-emerald-900';
    title = 'Lo está atendiendo una persona';
    steps = [botOn ? `${botName} está en pausa en este chat. Si ya terminaste, devuélvelo a la IA.` : 'Sigue la conversación desde aquí.'];
  } else if (aiWorking(c, now, botOn)) {
    tone = 'bg-violet-50 border-violet-100 text-violet-900';
    title = `${botName} lo está atendiendo`;
    steps = ['No necesitas hacer nada. Si escribes tú, la IA se pausa en este chat.'];
  }
  return (
    <section className={`rounded-xl border p-3 ${tone}`}>
      <p className="text-[13px] font-semibold">{title}</p>
      <ul className="mt-1.5 space-y-1 text-[13px]">
        {steps.filter(Boolean).map((s) => (
          <li key={s}>• {s}</li>
        ))}
        {left > 0 && left < 2 * 3600000 && <li>• Quedan menos de 2 horas para responder gratis por WhatsApp.</li>}
      </ul>
      {needsHelp(c) && (
        <button onClick={onSolved} disabled={busy} className="mt-3 mr-2 h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 disabled:opacity-50">
          <CheckCheck className="w-3.5 h-3.5" /> Ya está resuelto
        </button>
      )}
      {waiting && (
        <button onClick={() => onDone(true)} disabled={busy} className="mt-3 mr-2 h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 bg-white border border-red-200 text-red-800 hover:bg-red-100 disabled:opacity-50">
          <CheckCheck className="w-3.5 h-3.5" /> No necesita respuesta
        </button>
      )}
      {!waiting && c.doneAt && (
        <p className="mt-2 text-[12px] opacity-80">
          Marcado como «no necesita respuesta».{' '}
          <button onClick={() => onDone(false)} disabled={busy} className="font-semibold underline disabled:opacity-50">
            Deshacer
          </button>
        </p>
      )}
      {botOn && (
        <button
          onClick={() => onBot(!c.bot?.paused)}
          disabled={busy}
          className={`mt-3 h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 ${c.bot?.paused ? 'bg-violet-600 text-white hover:bg-violet-700' : 'bg-white border border-violet-200 text-violet-800 hover:bg-violet-50'}`}
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : c.bot?.paused ? <Sparkles className="w-3.5 h-3.5" /> : <Hand className="w-3.5 h-3.5" />}
          {c.bot?.paused ? `Devolver a ${botName}` : 'Tomar el control'}
        </button>
      )}
    </section>
  );
}

// Phones and tablets type on a touch keyboard: there Enter adds a line instead of sending.
const touchKeyboard = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(pointer: fine)').matches;

export default function OmnichannelInbox() {
  const { stores, chosen, sel } = useInboxStores();
  const [cloud, setCloud] = useState<boolean | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [storeData, setStoreData] = useState<Record<string, StoreData>>({});
  const [loaded, setLoaded] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  // /crm?c=<phone>&org=<store> opens that chat (links from Inicio, Agenda and Pedidos).
  const [wanted, setWanted] = useState<{ id: string; org: string } | null>(() => {
    if (typeof window === 'undefined') return null;
    const q = new URLSearchParams(window.location.search);
    const c = (q.get('c') || '').trim();
    if (!c) return null;
    return { id: CHAT_ID_RE.test(c) ? c : c.replace(/\D/g, ''), org: q.get('org') || '' }; // "+57 300…" still works for phones
  });
  const [activeKey, setActiveKey] = useState('');
  const [messages, setMessages] = useState<WaMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [search, setSearch] = useState('');
  // Words found inside the messages of every chat (not only the last one), from each store shown.
  type Hit = { id: string; conversationId: string; name: string | null; direction: 'in' | 'out'; text: string; at: string; org: string; key: string };
  const [hits, setHits] = useState<{ q: string; list: Hit[]; loading: boolean }>({ q: '', list: [], loading: false });
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [botBusy, setBotBusy] = useState(false);
  const [me, setMe] = useState('');
  const [others, setOthers] = useState<{ name: string; typing: boolean }[]>([]);
  const typingAt = useRef(0);
  const [replies, setReplies] = useState<QuickReply[]>([]);
  // List order: newest activity first (like WhatsApp) or what needs a person first. Remembered per browser.
  const [order, setOrder] = useState<'recent' | 'priority'>('recent');
  useEffect(() => {
    try {
      if (localStorage.getItem(ORDER_KEY) === 'priority') setOrder('priority');
    } catch {}
  }, []);
  const pickOrder = (o: 'recent' | 'priority') => {
    setOrder(o);
    try {
      localStorage.setItem(ORDER_KEY, o);
    } catch {}
  };
  const [focus, setFocus] = useState<Focus>(() => (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('f') === 'handoff' ? 'help' : 'all'));
  const [adv, setAdv] = useState<Adv>(() => {
    if (typeof window === 'undefined') return '';
    const f = new URLSearchParams(window.location.search).get('f') || '';
    return (ADV.map((a) => a.id) as string[]).includes(f) ? (f as Adv) : '';
  });
  // Coming from a link inside Konnexa (Pedidos → "Ir al chat"), the address may not be updated yet when the state
  // above is first read: read the link again once the page is shown, and when the search opens another chat here.
  useEffect(() => {
    const read = () => {
      const q = new URLSearchParams(window.location.search);
      const c = (q.get('c') || '').trim();
      if (c) setWanted({ id: CHAT_ID_RE.test(c) ? c : c.replace(/\D/g, ''), org: q.get('org') || '' });
      const f = q.get('f') || '';
      if (f === 'handoff') setFocus('help');
      else if ((ADV.map((a) => a.id) as string[]).includes(f)) setAdv(f as Adv);
    };
    read();
    window.addEventListener(OPEN_LINK_EVENT, read);
    return () => window.removeEventListener(OPEN_LINK_EVENT, read);
  }, []);
  const [tagFilter, setTagFilter] = useState(''); // tag name (stores have their own tags)
  const [adFilter, setAdFilter] = useState(''); // ad id ('none' = didn't come from an ad)
  const [statusFilter, setStatusFilter] = useState(''); // order status label ('none' = chat without an order)
  const [channel, setChannel] = useState<'' | ChatChannel>('');
  const [period, setPeriod] = useState<Period>('all');
  const [since, setSince] = useState('');
  const [until, setUntil] = useState('');
  const [advOpen, setAdvOpen] = useState(false);
  const [manage, setManage] = useState<'tags' | 'replies' | 'team' | null>(null);
  // Quick reply menu: open with ⚡ (query typed in the box is ignored) or by typing "/atajo".
  const [qr, setQr] = useState<{ open: boolean; slash: boolean; highlight: number }>({ open: false, slash: false, highlight: 0 });
  const [orderOpen, setOrderOpen] = useState(false); // right panel on small screens
  const [panelTab, setPanelTab] = useState<PanelTab>('todo');
  const [editCustomer, setEditCustomer] = useState(0); // bumps to open the customer data editor in "Venta"
  const [newOrder, setNewOrder] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [sound, setSound] = useState(true);
  const [tplBusy, setTplBusy] = useState(false);
  const [pastedFile, setPastedFile] = useState<{ file: File; n: number } | null>(null);
  const [tplMsg, setTplMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const advRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(activeKey);
  activeRef.current = activeKey;

  const currentId = stores?.find((s) => s.current)?.id || '';
  const multi = (stores?.length || 0) > 1;
  // Stores to load: the chosen ones; without the store list (no database, old session) the session's store.
  const targets = useMemo(() => (!stores ? null : stores.length ? (chosen || []).map((s) => ({ id: s.id, name: s.name })) : [{ id: '', name: '' }]), [stores, chosen]);
  const targetsRef = useRef(targets);
  targetsRef.current = targets;
  useEffect(() => {
    const q = search.trim();
    if (q.length < 3 || !targets?.length) {
      setHits({ q: '', list: [], loading: false });
      return;
    }
    setHits((h) => ({ ...h, loading: true }));
    const t = setTimeout(async () => {
      const res = await Promise.allSettled(targets.map((s) => api<{ results: Omit<Hit, 'org' | 'key'>[] }>(`/api/whatsapp/search?q=${encodeURIComponent(q)}`, { headers: hdr(s.id) })));
      const list: Hit[] = [];
      res.forEach((r, i) => r.status === 'fulfilled' && r.value.results.forEach((h) => list.push({ ...h, org: targets[i].id, key: keyOf(targets[i].id, h.conversationId) })));
      list.sort((a, b) => b.at.localeCompare(a.at));
      setHits((cur) => (search.trim() === q || cur.q === '' ? { q, list, loading: false } : cur));
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, targets]);
  const currentRef = useRef(currentId);
  currentRef.current = currentId;
  const hdr = (org: string) => chatOrgHeaders(org && org !== currentRef.current ? org : null);

  const active = conversations.find((c) => c.key === activeKey) || null;
  const activeOrg = activeKey ? splitKey(activeKey).org : '';
  // Requests made by the parts of the open chat (tags, order, attachments, team) go to its store.
  setChatOrg(activeOrg && activeOrg !== currentId ? activeOrg : null);
  useEffect(() => () => setChatOrg(null), []);
  const sd: StoreData | null = storeData[activeOrg] || null;
  const tags = sd?.tags || [];
  const agents = sd?.agents || [];
  const botInfo = sd?.bot || null;
  const wa = sd?.wa || null;

  useEffect(() => {
    isCloud().then(setCloud);
    setSound(soundOn());
    try {
      setMe(localStorage.getItem(ME_KEY) || '');
    } catch {}
    const sync = () => setSound(soundOn());
    window.addEventListener(SOUND_EVENT, sync);
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => {
      window.removeEventListener(SOUND_EVENT, sync);
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (!advOpen) return;
    const out = (e: MouseEvent) => advRef.current && !advRef.current.contains(e.target as Node) && setAdvOpen(false);
    document.addEventListener('mousedown', out);
    return () => document.removeEventListener('mousedown', out);
  }, [advOpen]);

  const loadConversations = useCallback(async () => {
    const list = targetsRef.current;
    if (!list) return;
    if (!list.length) {
      setConversations([]);
      setStoreData({});
      setLoaded(true);
      return;
    }
    type R = { conversations: Omit<Conversation, 'org' | 'key'>[]; tags: CrmTag[]; agents: Agent[]; bot?: BotInfo; whatsapp: WaStatus; me?: StoreData['me']; social?: StoreData['social'] };
    const results = await Promise.allSettled(list.map((s) => api<R>('/api/whatsapp/conversations', { headers: hdr(s.id) })));
    if (targetsRef.current !== list) return; // the chosen stores changed meanwhile
    const data: Record<string, StoreData> = {};
    const all: Conversation[] = [];
    let fails = 0;
    let lastError = '';
    results.forEach((r, i) => {
      const s = list[i];
      if (r.status === 'rejected') {
        fails++;
        lastError = r.reason?.message || 'Error';
        data[s.id] = { id: s.id, name: s.name, tags: [], agents: [], bot: null, wa: null, me: null, social: { messenger: false, instagram: false }, error: lastError };
        return;
      }
      const d = r.value;
      data[s.id] = { id: s.id, name: s.name, tags: d.tags || [], agents: d.agents || [], bot: d.bot || null, wa: d.whatsapp, me: d.me || null, social: d.social || { messenger: false, instagram: false } };
      for (const c of d.conversations) all.push({ ...(c as Conversation), org: s.id, key: keyOf(s.id, c.id) });
    });
    setStoreData(data);
    setConversations(all);
    setListError(fails === list.length ? lastError : null);
    setLoaded(true);
    setUpdatedAt(new Date());
    setNow(Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadMessages = useCallback(async (key: string, polling = false) => {
    const { org, id } = splitKey(key);
    // The regular check also says "I still have this chat open", so others see it and don't answer at the same time.
    const here = polling ? `?here=${Date.now() - typingAt.current < 8000 ? 1 : 0}` : '';
    try {
      const d = await api<{ messages: WaMessage[]; conversation: Conversation; others?: { name: string; typing: boolean }[] }>(`/api/whatsapp/conversations/${id}/messages${here}`, { headers: hdr(org) });
      if (activeRef.current !== key) return;
      setOthers(d.others || []);
      // Only replace when something changed, so polling doesn't re-scroll the thread.
      const sig = (xs: WaMessage[]) => xs.map((m) => `${m.id}:${m.status}`).join('|');
      setMessages((prev) => (sig(prev) === sig(d.messages) ? prev : d.messages));
      setConversations((prev) =>
        prev.some((c) => c.key === key)
          ? prev.map((c) => (c.key === key ? { ...c, ...d.conversation, org: c.org, key: c.key, tags: c.tags, assignee: c.assignee, bot: c.bot, ad: c.ad, unread_count: c.unread_count } : c))
          : [...prev, { ...(d.conversation as Conversation), org, key, tags: [], assignee: null, bot: null, ad: null }], // an older chat opened from the search
      );
      if (d.conversation.unread_count > 0) {
        await api(`/api/whatsapp/conversations/${id}/read`, { method: 'POST', headers: hdr(org) });
        setConversations((prev) => prev.map((c) => (c.key === key ? { ...c, unread_count: 0 } : c)));
        window.dispatchEvent(new Event(UNREAD_REFRESH_EVENT));
      }
    } catch {
      // Keep what is on screen; the next poll retries.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "I have this chat open / I'm writing", right when it happens; afterwards loadMessages keeps saying it.
  const sendPresence = useCallback((key: string, typing: boolean) => {
    const { org, id } = splitKey(key);
    fetch(`/api/whatsapp/conversations/${id}/presence`, { method: 'POST', headers: { 'content-type': 'application/json', ...hdr(org) }, body: JSON.stringify({ typing }) })
      .then((r) => r.json())
      .then((d) => d.success && activeRef.current === key && setOthers(d.others || []))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    (window as any).__lpActiveChat = activeKey ? splitKey(activeKey).id : ''; // the menu skips the notice for the chat on screen
    setOthers([]);
    if (!cloud || !activeKey) return;
    sendPresence(activeKey, false);
  }, [cloud, activeKey, sendPresence]);

  // Load now when the chosen stores change, then poll while the tab is visible.
  useEffect(() => {
    if (!cloud || !targets) return;
    loadConversations();
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      loadConversations();
      if (activeRef.current) loadMessages(activeRef.current, true);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [cloud, targets, loadConversations, loadMessages]);

  // The open chat's store was removed from the view.
  useEffect(() => {
    if (activeKey && targets && !targets.some((t) => t.id === splitKey(activeKey).org)) setActiveKey('');
  }, [targets, activeKey]);

  // Open the chat from the link once the list is in.
  useEffect(() => {
    if (!wanted || !loaded) return;
    const hit =
      conversations.find((c) => c.id === wanted.id && (!wanted.org || c.org === wanted.org || (!c.org && wanted.org === currentId))) ||
      (!wanted.org ? conversations.find((c) => c.id === wanted.id && (c.org === currentId || !c.org)) || conversations.find((c) => c.id === wanted.id) : null);
    setActiveKey(hit ? hit.key : keyOf(wanted.org && wanted.org !== currentId ? wanted.org : currentId, wanted.id));
    setWanted(null);
  }, [wanted, loaded, conversations, currentId]);

  // Quick replies of the open chat's store.
  useEffect(() => {
    if (!cloud) return;
    crmApi<{ items: QuickReply[] }>('/api/whatsapp/quick-replies', { headers: hdr(activeOrg) })
      .then((d) => setReplies(d.items))
      .catch(() => setReplies([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud, activeOrg]);

  useEffect(() => {
    setMessages([]);
    setSendError(null);
    setText('');
    setQr({ open: false, slash: false, highlight: 0 });
    setOrderOpen(false);
    setTplMsg(null);
    if (!activeKey) return;
    setThreadLoading(true);
    loadMessages(activeKey).finally(() => setThreadLoading(false));
  }, [activeKey, loadMessages]);

  // Scroll only the thread (scrollIntoView also moves the page, which hid the top on phones).
  useEffect(() => {
    const box = threadRef.current;
    if (box) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  // Grow the reply box with its text (up to ~6 lines).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const left = windowLeft(active?.last_inbound_at, now);
  const canReply = left > 0;
  const botOn = (c: Conversation) => Boolean(storeData[c.org]?.bot?.enabled);
  const storeName = (org: string) => storeData[org]?.name || stores?.find((s) => s.id === org)?.name || '';
  const myAgentId = (org: string) => storeData[org]?.me?.agentId || (org === currentId || !org ? me : '');
  const agentName = (c: Conversation) => (c.assignee && storeData[c.org]?.agents.find((a) => a.id === c.assignee)?.name) || null;
  const tagsOf = (c: Conversation) => {
    const byId = Object.fromEntries((storeData[c.org]?.tags || []).map((t) => [t.id, t]));
    return (c.tags || []).map((id) => byId[id]).filter(Boolean) as CrmTag[];
  };

  // The order's phone was corrected and no longer matches this chat's number.
  const otherPhone = (c: Conversation) => {
    const d = (c.order?.phone || '').replace(/\D/g, '');
    if (!d || isSocialChat(c.id)) return false;
    const tail = d.slice(-Math.min(10, d.length));
    return !c.id.endsWith(tail);
  };

  const sendTemplate = async () => {
    if (!active?.order) return;
    setTplBusy(true);
    setTplMsg(null);
    try {
      const d = await crmApi<{ to?: string }>('/api/whatsapp/confirm', { method: 'POST', body: JSON.stringify({ orderId: active.order.id }) });
      setTplMsg({ ok: true, text: 'Plantilla enviada. Cuando el cliente responda, se abre de nuevo la ventana de 24 horas.' });
      loadMessages(active.key);
      await loadConversations();
      // The order's phone was corrected: the template went to another chat.
      if (d.to && d.to !== active.id) setWanted({ id: d.to, org: active.org });
    } catch (e: any) {
      setTplMsg({ ok: false, text: e.message });
    } finally {
      setTplBusy(false);
    }
  };

  // ---------- filters ----------

  const socialOn = Object.values(storeData).some((s) => s.social.messenger || s.social.instagram) || conversations.some((c) => isSocialChat(c.id));
  const allTagNames = useMemo(() => Array.from(new Set(Object.values(storeData).flatMap((s) => s.tags.map((t) => t.name)))).sort((a, b) => a.localeCompare(b)), [storeData]);

  const base = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (channel && chatChannel(c.id) !== channel) return false;
      // Chats waiting for a person always show, whatever the period.
      if (!needsHelp(c) && !inPeriod(c, period, since, until, now)) return false;
      if (adv === 'unread' && !(c.unread_count > 0) && c.key !== activeKey) return false; // the one being read stays in place
      if (adv === 'unanswered' && !isUnanswered(c)) return false;
      if (adv === 'pending' && !(c.order && PENDING_ORDER.includes(c.order.status))) return false;
      if (adv === 'confirmed' && c.order?.status !== 'confirmed_by_voice') return false;
      if (adv === 'cart' && c.order?.source !== 'shopify_cart' && !(c.cart && !c.order)) return false;
      if (adv === 'shopify' && c.order?.source !== 'shopify') return false;
      if (adv === 'mine' && (!myAgentId(c.org) || c.assignee !== myAgentId(c.org))) return false;
      if (adv === 'unassigned' && c.assignee) return false;
      const tagNames = tagsOf(c).map((t) => t.name);
      if (tagFilter && !tagNames.includes(tagFilter)) return false;
      if (adFilter && (adFilter === 'none' ? Boolean(c.ad) : adFilter === 'any' ? !c.ad : c.ad?.id !== adFilter)) return false;
      if (statusFilter && (statusFilter === 'none' ? Boolean(c.order) : !c.order || statusName(c.order.status) !== statusFilter)) return false;
      if (!q) return true;
      return [c.name, c.id, c.last_message, c.order?.orderNumber, c.order?.productName, c.order?.customerName, storeName(c.org), c.ad?.name, c.ad?.campaign, c.ad?.headline, ...tagNames].some((v) => v?.toLowerCase().includes(q));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, storeData, search, channel, period, since, until, adv, tagFilter, adFilter, statusFilter, now, me, adv === 'unread' ? activeKey : '']);
  const unreadChats = conversations.filter((c) => c.unread_count > 0).length;
  // Shows all of them: any other filter would hide some and the number wouldn't match.
  const toggleUnread = () => {
    if (adv !== 'unread') {
      setFocus('all');
      setPeriod('all');
      setSearch('');
      setTagFilter('');
      setAdFilter('');
      setStatusFilter('');
      setChannel('');
    }
    setAdv(adv === 'unread' ? '' : 'unread');
  };

  const counts = useMemo(
    () => ({
      help: base.filter(needsHelp).length,
      retake: base.filter((c) => isRetake(c, now)).length,
      ai: base.filter((c) => aiWorking(c, now, botOn(c))).length,
      attending: base.filter(isAttending).length,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, now, storeData],
  );

  const filtered = useMemo(() => {
    const list = base.filter((c) => {
      if (focus === 'help') return needsHelp(c);
      if (focus === 'retake') return isRetake(c, now);
      if (focus === 'ai') return aiWorking(c, now, botOn(c));
      if (focus === 'attending') return isAttending(c);
      return true;
    });
    if (order === 'recent') return list.sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));
    // First what needs a person: handed over, then customers waiting, then chats to pick up, then the rest.
    const rank = (c: Conversation) => (needsHelp(c) ? 0 : isUnanswered(c) && (!botOn(c) || c.bot?.paused) ? 1 : isRetake(c, now) ? 2 : 3);
    const at = (c: Conversation) => (needsHelp(c) ? c.bot?.at || c.last_message_at || '' : c.last_message_at || '');
    return list.sort((a, b) => rank(a) - rank(b) || at(b).localeCompare(at(a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, focus, now, storeData, order]);

  const advActive = Boolean(adv || tagFilter || adFilter || statusFilter || channel);
  // Order statuses of the chats, in the Pedidos order, with how many chats each (for the "Estado del pedido" filter).
  const statusOptions = useMemo(() => {
    const n = new Map<string, number>();
    let none = 0;
    for (const c of conversations) {
      if (!c.order) none++;
      else n.set(statusName(c.order.status), (n.get(statusName(c.order.status)) || 0) + 1);
    }
    const order = Array.from(new Set(Object.values(ORDER_STATUS).map((x) => x.label)));
    const list = Array.from(n.entries()).sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99)).map(([label, count]) => ({ label, count }));
    return { list, none };
  }, [conversations]);
  // Ads that brought customers, most chats first (for the "Anuncio" filter).
  const adOptions = useMemo(() => {
    const m = new Map<string, { id: string; label: string; n: number }>();
    for (const c of conversations) {
      if (!c.ad) continue;
      const cur = m.get(c.ad.id) || { id: c.ad.id, label: adName(c.ad), n: 0 };
      cur.n++;
      if (c.ad.name) cur.label = c.ad.name;
      m.set(c.ad.id, cur);
    }
    return Array.from(m.values()).sort((a, b) => b.n - a.n);
  }, [conversations]);
  const meAgent = agents.find((a) => a.id === myAgentId(activeOrg)) || null;
  const ownAgent = storeData[currentId]?.me?.agentId ? storeData[currentId].agents.find((a) => a.id === storeData[currentId].me?.agentId) || null : null;
  const toggleAvailable = async () => {
    if (!ownAgent) return;
    try {
      const d = await api<{ agent: CrmTag & { available?: boolean } }>('/api/whatsapp/agents', { method: 'PATCH', body: JSON.stringify({ available: ownAgent.available === false }) });
      setStoreData((all) => ({ ...all, [currentId]: { ...all[currentId], agents: all[currentId].agents.map((a) => (a.id === d.agent.id ? { ...a, available: d.agent.available } : a)) } }));
    } catch {}
  };
  const chooseMe = (id: string) => {
    setMe(id);
    try {
      if (id) localStorage.setItem(ME_KEY, id);
      else localStorage.removeItem(ME_KEY);
    } catch {}
  };
  const markAllRead = async () => {
    await Promise.all((targets || []).map((s) => fetch('/api/whatsapp/conversations/read-all', { method: 'POST', headers: hdr(s.id) }).catch(() => null)));
    await loadConversations();
    window.dispatchEvent(new Event(UNREAD_REFRESH_EVENT));
  };

  // ---------- quick replies ----------

  const replyVars = (c: Conversation | null) => {
    const o = c?.order;
    return {
      nombre: ((o?.customerName || c?.name || '').trim().split(/\s+/)[0] || '').replace(/^./, (x) => x.toUpperCase()),
      pedido: o?.orderNumber || '',
      producto: o ? [o.productName, o.comboName].filter(Boolean).join(' - ') : '',
      total: o ? money(o.totalAmount) : '',
      ciudad: o?.city || '',
      direccion: o?.address || '',
      transportadora: o?.carrier || '',
      guia: o?.trackingNumber || '',
    };
  };
  const fillReply = (r: QuickReply) => fillQuickReply(r.body, replyVars(active));
  const slashQuery = qr.slash ? (/^\/(\S*)$/.exec(text)?.[1] ?? '') : '';
  const menuList = qr.open ? matchReplies(replies, slashQuery) : [];

  const pickReply = (r: QuickReply) => {
    const body = fillReply(r);
    // "/atajo" is replaced; with ⚡ the reply is added after what is already written.
    setText((cur) => (qr.slash || !cur.trim() ? body : `${cur.replace(/\s+$/, '')}\n${body}`));
    setQr({ open: false, slash: false, highlight: 0 });
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  const onTextChange = (v: string) => {
    setText(v);
    // Tell the team I'm writing here (at most every 5 s).
    if (activeKey && v.trim() && Date.now() - typingAt.current > 5000) {
      typingAt.current = Date.now();
      sendPresence(activeKey, true);
    }
    if (/^\/\S*$/.test(v)) setQr({ open: true, slash: true, highlight: 0 });
    else if (qr.slash) setQr({ open: false, slash: false, highlight: 0 });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (qr.open && menuList.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = menuList.length;
        setQr((s) => ({ ...s, highlight: (s.highlight + (e.key === 'ArrowDown' ? 1 : n - 1)) % n }));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickReply(menuList[Math.min(qr.highlight, menuList.length - 1)]);
        return;
      }
    }
    if (qr.open && e.key === 'Escape') {
      e.preventDefault();
      setQr({ open: false, slash: false, highlight: 0 });
      return;
    }
    // Computer: Enter sends (Shift+Enter = new line). Phone or tablet: Enter is a new line; the button sends.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !touchKeyboard()) {
      e.preventDefault();
      handleSend();
    }
  };

  // ---------- chat actions ----------

  const patchActive = (patch: Partial<Conversation>) => {
    const key = activeKey;
    setConversations((prev) => prev.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  };

  const setBotPaused = async (paused: boolean) => {
    if (!active) return;
    setBotBusy(true);
    try {
      await crmApi(`/api/whatsapp/conversations/${active.id}/bot`, { method: 'POST', body: JSON.stringify({ action: paused ? 'pause' : 'resume' }) });
      patchActive({ bot: paused ? { paused: true, reason: 'human', note: null } : null });
    } finally {
      setBotBusy(false);
    }
  };

  const markDone = async (done: boolean) => {
    if (!active) return;
    setBotBusy(true);
    try {
      const d = await crmApi<{ doneAt: string | null }>(`/api/whatsapp/conversations/${active.id}/done`, { method: 'PUT', body: JSON.stringify({ done }) });
      patchActive({ doneAt: d.doneAt });
    } finally {
      setBotBusy(false);
    }
  };

  // "Ya está resuelto": the chat leaves "Necesitan tu ayuda" without writing in it. With the AI on it stays paused
  // (there is a button to hand the chat back); a customer's last message no longer counts as waiting.
  const markSolved = async () => {
    if (!active) return;
    const waits = isUnanswered(active);
    await setBotPaused(Boolean(botInfo?.enabled));
    if (waits) await markDone(true);
  };

  const assign = async (agentId: string | null) => {
    if (!active) return;
    const d = await crmApi<{ assignee: string | null }>(`/api/whatsapp/conversations/${active.id}/assign`, { method: 'PUT', body: JSON.stringify({ agentId }) });
    patchActive({ assignee: d.assignee });
  };

  const saveConvTags = async (ids: string[]) => {
    if (!active) return;
    const d = await crmApi<{ tags: string[] }>(`/api/whatsapp/conversations/${active.id}/tags`, { method: 'PUT', body: JSON.stringify({ tags: ids }) });
    patchActive({ tags: d.tags });
    // Tagging the chat "Confirmado" while its order still waits confirms the order too (same as its Confirmar button),
    // so the chat never shows "Pendiente" and "Confirmado" at once.
    const byId = Object.fromEntries((storeData[active.org]?.tags || []).map((t) => [t.id, t]));
    const added = ids.filter((id) => !(active.tags || []).includes(id)).map((id) => byId[id]?.name || '');
    if (active.order && PENDING_ORDER.includes(active.order.status) && added.some((n) => norm(n) === 'confirmado')) {
      try {
        await crmApi(`/api/orders/${active.order.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed_by_voice' }) });
      } catch (e: any) {
        setSendError(`La etiqueta quedó puesta, pero no se pudo confirmar el pedido: ${e.message}`);
      }
      loadConversations();
    }
  };

  const onOrderChanged = async (action: OrderAction, extra?: { carrier?: string; trackingNumber?: string; openChat?: string }) => {
    await loadConversations();
    // The confirmation went to the corrected number: open that chat.
    if (extra?.openChat && active && extra.openChat !== active.id) setWanted({ id: extra.openChat, org: active.org });
    // After shipping, leave the "despachado" message (with the tracking number if given) ready to review and send.
    if (action === 'shipped' && canReply && !text.trim()) {
      const vars = { ...replyVars(active), pedido: '', transportadora: extra?.carrier || '', guia: extra?.trackingNumber || '' };
      const withGuide = extra?.trackingNumber ? replies.find((x) => x.shortcut === 'guia') : null;
      const r = withGuide || replies.find((x) => x.shortcut === 'envio');
      if (r) setText(fillQuickReply(r.body, vars));
      else if (extra?.trackingNumber) setText(fillQuickReply('Hola {nombre} 🚚 Tu pedido ya va en camino con {transportadora}. Número de guía: {guia}.', vars));
    }
  };

  const handleSend = async () => {
    const body = text.trim();
    if (!body || !active || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await api(`/api/whatsapp/conversations/${active.id}/messages`, { method: 'POST', body: JSON.stringify({ text: body }), headers: hdr(active.org) });
      setText('');
      setQr({ open: false, slash: false, highlight: 0 });
      if (botInfo?.enabled || needsHelp(active)) patchActive({ bot: { paused: true, reason: 'human', note: null } });
      await loadMessages(active.key);
      loadConversations();
    } catch (e: any) {
      setSendError(e.message);
      loadMessages(active.key);
    } finally {
      setSending(false);
    }
  };

  const card = 'bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

  // ---------- empty states ----------

  const activeStatus = active ? chatStatus(active, now, botOn(active), agentName(active)) : null;
  // "Qué hacer / Venta" beside the chat (wide screens): open by itself when the chat needs a person, folded while
  // the AI handles it; the button keeps the person's own choice on this device.
  const [panelChoice, setPanelChoice] = useState<'open' | 'closed' | ''>('');
  useEffect(() => {
    try {
      const v = localStorage.getItem('konnexa_chat_panel');
      if (v === 'open' || v === 'closed') setPanelChoice(v);
    } catch {}
  }, []);
  const panelAuto = Boolean(active && (needsHelp(active) || isAttending(active) || (isUnanswered(active) && (!botOn(active) || active.bot?.paused)) || !aiWorking(active, now, botOn(active))));
  const panelShown = panelChoice ? panelChoice === 'open' : panelAuto;
  const togglePanel = () => {
    if (typeof window !== 'undefined' && !window.matchMedia('(min-width: 1280px)').matches) return setOrderOpen(true);
    const next = panelShown ? 'closed' : 'open';
    setPanelChoice(next);
    try {
      localStorage.setItem('konnexa_chat_panel', next);
    } catch {}
  };
  // "Corregir datos del cliente" (under a message WhatsApp couldn't deliver): open Venta with the editor.
  const openCustomerEditor = () => {
    setPanelTab('sale');
    if (typeof window !== 'undefined' && !window.matchMedia('(min-width: 1280px)').matches) setOrderOpen(true);
    else setPanelChoice('open');
    setEditCustomer((n) => n + 1);
  };
  const [adOpen, setAdOpen] = useState(false);
  useEffect(() => setAdOpen(false), [activeKey]);
  // Phones: an open chat takes the whole screen (the app's top bar and tab bar hide).
  useEffect(() => {
    if (activeKey) document.body.dataset.chatOpen = '1';
    else delete document.body.dataset.chatOpen;
    return () => {
      delete document.body.dataset.chatOpen;
    };
  }, [activeKey]);
  // With the keyboard open, the chat fits the visible area, so the top bar (and its back arrow) stays on screen.
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!activeKey || !vv) return;
    const root = document.documentElement;
    const fit = () => {
      root.style.setProperty('--kx-vvh', `${Math.round(vv.height)}px`);
      root.style.setProperty('--kx-vvtop', `${Math.round(vv.offsetTop)}px`);
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
      root.style.removeProperty('--kx-vvh');
      root.style.removeProperty('--kx-vvtop');
    };
  }, [activeKey]);

  if (cloud === null) {
    return (
      <div className="flex-1 min-h-0">
        <Skeleton shape="chat" className="h-full" />
      </div>
    );
  }

  if (!cloud) {
    return (
      <div className={`${card} flex-1 flex items-center justify-center p-8`}>
        <div className="max-w-md text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
            <MessageSquare className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">La bandeja necesita la base de datos</h2>
          <p className="text-sm text-slate-500">
            Los mensajes de WhatsApp se guardan en Supabase. Configura <code className="text-xs bg-slate-100 px-1 rounded">SUPABASE_URL</code> y{' '}
            <code className="text-xs bg-slate-100 px-1 rounded">SUPABASE_SERVICE_ROLE_KEY</code> y después conecta WhatsApp en Integraciones.
          </p>
        </div>
      </div>
    );
  }

  const cards: { id: Exclude<Focus, 'all'>; label: string; n: number; Icon: typeof Clock; tone: string; on: string }[] = [
    { id: 'help', label: 'Necesitan tu ayuda', n: counts.help, Icon: AlertTriangle, tone: 'bg-amber-50/80 text-amber-600', on: 'ring-amber-400' },
    { id: 'retake', label: 'Por retomar', n: counts.retake, Icon: Clock, tone: 'bg-violet-50/70 text-violet-600', on: 'ring-violet-400' },
    { id: 'ai', label: 'IA trabajando', n: counts.ai, Icon: Bot, tone: 'bg-sky-50/70 text-sky-600', on: 'ring-sky-400' },
    { id: 'attending', label: 'Atendiendo', n: counts.attending, Icon: UserRound, tone: 'bg-emerald-50/70 text-emerald-600', on: 'ring-emerald-400' },
  ];
  const storeErrors = Object.values(storeData).filter((s) => s.error);
  const notConnected = wa && !wa.sending && active && !isSocialChat(active.id);

  const panel = active && (
    <CustomerPanel
      conversationId={active.id}
      order={active.order}
      orderChip={(st) => <OrderChip status={st} />}
      onOrderChanged={onOrderChanged}
      onCreateOrder={() => setNewOrder(true)}
      tab={panelTab}
      onTab={setPanelTab}
      editCustomer={editCustomer}
      guide={<Guide c={active} now={now} botOn={Boolean(botInfo?.enabled)} botName={botInfo?.name || 'La IA'} busy={botBusy} onBot={setBotPaused} onDone={markDone} onSolved={() => markSolved().catch((e) => setSendError(e.message))} />}
    />
  );

  return (
    <div className={`${card} kx-inbox flex-1 flex flex-col min-h-0 overflow-hidden text-slate-800`}>
      {/* Top bar: stores, search, filters, period and the four attention cards */}
      <div className={`${activeKey ? 'hidden md:block' : ''} shrink-0 border-b border-slate-200 bg-slate-50/80 px-3 sm:px-4 pt-2.5 pb-2.5 space-y-2 ${active ? '' : 'sm:pt-3 sm:pb-3 sm:space-y-3'}`}>
        <div className="flex flex-wrap items-center gap-2">
          {stores && <StorePicker stores={stores} sel={sel} />}
          <div className="relative order-1 sm:order-none flex-1 min-w-0 sm:min-w-[180px] sm:max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cliente, teléfono o una palabra…"
              className="w-full h-10 text-[16px] sm:text-[13px] bg-white border border-slate-200 rounded-xl pl-9 pr-8 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" aria-label="Limpiar">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div ref={advRef} className="relative order-2 sm:order-none">
            <button
              onClick={() => setAdvOpen((o) => !o)}
              aria-label="Filtros avanzados y ajustes"
              className={`h-10 px-3 rounded-xl border text-[13px] font-medium inline-flex items-center gap-1.5 ${advActive ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}
            >
              <FilterIcon className="w-4 h-4" /> <span className="hidden sm:inline">Filtros avanzados</span> <ChevronDown className="w-3.5 h-3.5 hidden sm:block" />
            </button>
            {advOpen && (
              <div className="absolute z-40 mt-2 right-0 sm:right-auto sm:left-0 w-[min(calc(100vw-2rem),340px)] bg-white rounded-2xl border border-slate-200 shadow-xl p-3 space-y-3 text-[13px]">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1.5">Mostrar</p>
                  <div className="flex flex-wrap gap-1.5">
                    {ADV.filter((a) => a.id !== 'mine' && a.id !== 'unassigned' ? true : Object.values(storeData).some((s) => s.agents.length)).map((a) => (
                      <button key={a.id || 'all'} onClick={() => setAdv(a.id)} className={`h-7 px-2.5 rounded-full text-[12px] font-medium ${adv === a.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                        {a.label}
                      </button>
                    ))}
                  </div>
                </div>
                {socialOn && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1.5">Canal</p>
                    <div className="flex flex-wrap gap-1.5">
                      {([['', 'Todos'], ['whatsapp', 'WhatsApp'], ['messenger', 'Messenger'], ['instagram', 'Instagram']] as ['' | ChatChannel, string][]).map(([k, label]) => (
                        <button key={k || 'all'} onClick={() => setChannel(k)} className={`h-7 px-2.5 rounded-full text-[12px] font-medium ${channel === k ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {allTagNames.length > 0 && (
                  <label className="block">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Etiqueta</span>
                    <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} className="mt-1.5 w-full h-9 border border-slate-200 rounded-lg px-2 bg-white text-slate-700">
                      <option value="">Todas las etiquetas</option>
                      {allTagNames.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {statusOptions.list.length > 0 && (
                  <label className="block">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Estado del pedido</span>
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="mt-1.5 w-full h-9 border border-slate-200 rounded-lg px-2 bg-white text-slate-700">
                      <option value="">Todos los estados</option>
                      {statusOptions.list.map((o) => (
                        <option key={o.label} value={o.label}>
                          {o.label} ({o.count})
                        </option>
                      ))}
                      {statusOptions.none > 0 && <option value="none">Sin pedido ({statusOptions.none})</option>}
                    </select>
                  </label>
                )}
                {adOptions.length > 0 && (
                  <label className="block">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Anuncio</span>
                    <select value={adFilter} onChange={(e) => setAdFilter(e.target.value)} className="mt-1.5 w-full h-9 border border-slate-200 rounded-lg px-2 bg-white text-slate-700">
                      <option value="">Todos los chats</option>
                      <option value="any">Llegaron por un anuncio</option>
                      <option value="none">No llegaron por anuncio</option>
                      {adOptions.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label.length > 48 ? `${a.label.slice(0, 47)}…` : a.label} ({a.n})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {advActive && (
                  <button onClick={() => (setAdv(''), setTagFilter(''), setAdFilter(''), setStatusFilter(''), setChannel(''))} className="text-[12px] font-semibold text-brand-blue">
                    Quitar filtros
                  </button>
                )}
                <div className="border-t border-slate-100 pt-3 space-y-2">
                  <button onClick={markAllRead} className="w-full text-left text-slate-700 hover:text-slate-900 inline-flex items-center gap-2">
                    <CheckCheck className="w-4 h-4 text-slate-400" /> Marcar todo como leído
                  </button>
                  <button onClick={() => (setSoundOn(!sound), !sound && playMessageSound())} className="w-full text-left text-slate-700 hover:text-slate-900 inline-flex items-center gap-2">
                    {sound ? <Bell className="w-4 h-4 text-slate-400" /> : <BellOff className="w-4 h-4 text-slate-400" />} Sonido de mensaje nuevo: {sound ? 'activado' : 'apagado'}
                  </button>
                  <PushAlertsRow />
                  {ownAgent && (
                    <button onClick={toggleAvailable} className="w-full text-left text-slate-700 hover:text-slate-900 inline-flex items-center gap-2" title="Si estás ausente no te llegan chats nuevos del reparto automático">
                      <span className={`w-2.5 h-2.5 rounded-full ml-0.5 mr-0.5 ${ownAgent.available !== false ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                      {ownAgent.available !== false ? 'Disponible para chats nuevos' : 'Ausente (no recibes chats nuevos)'}
                    </button>
                  )}
                  {!multi && !storeData[currentId]?.me?.agentId && agents.length > 0 && (
                    <select value={me} onChange={(e) => chooseMe(e.target.value)} className="w-full h-9 border border-slate-200 rounded-lg px-2 bg-white text-slate-700" aria-label="¿Quién eres?">
                      <option value="">¿Quién eres? (para “Míos”)</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          Soy {a.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="border-t border-slate-100 pt-3">
                  <p className="text-[11px] text-slate-400 mb-1.5">{multi ? `Ajustes de ${storeName(activeOrg || currentId) || 'esta tienda'}` : 'Ajustes'}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] font-medium text-slate-600">
                    <button onClick={() => (setManage('tags'), setAdvOpen(false))} className="hover:text-slate-900">Etiquetas</button>
                    <button onClick={() => (setManage('tags'), setAdvOpen(false))} className="text-violet-700 hover:text-violet-900">Etiquetar con IA</button>
                    <button onClick={() => (setManage('replies'), setAdvOpen(false))} className="hover:text-slate-900">Respuestas rápidas</button>
                    <button onClick={() => (setManage('team'), setAdvOpen(false))} className="hover:text-slate-900">Equipo</button>
                    <Link href="/automations" className="hover:text-slate-900">Respuestas automáticas</Link>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="order-[10] sm:order-none w-full sm:w-auto flex items-center gap-1 overflow-x-auto max-w-full">
            <span className="hidden lg:inline text-[11px] font-semibold uppercase tracking-wide text-slate-400 mr-1">Periodo</span>
            {PERIODS.map((p) => (
              <button
                key={p.id}
                onClick={() => setPeriod(p.id)}
                className={`h-8 sm:h-9 px-3 rounded-full text-[13px] font-medium whitespace-nowrap ${period === p.id ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-white'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="hidden 2xl:flex items-center gap-1.5 text-[13px] text-slate-400">
            <input type="date" value={since} max={until || todayCo()} onChange={(e) => (setSince(e.target.value), setPeriod('custom'))} className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-slate-700" aria-label="Desde" />
            a
            <input type="date" value={until} min={since} max={todayCo()} onChange={(e) => (setUntil(e.target.value), setPeriod('custom'))} className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-slate-700" aria-label="Hasta" />
          </div>
          <span className="order-3 sm:order-none ml-auto sm:ml-0">
            <PushAlertsBell />
          </span>
          {updatedAt && <span className="ml-auto hidden xl:inline text-[12px] text-slate-400">Actualizado {updatedAt.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}</span>}
        </div>

        <div className={`grid grid-flow-col auto-cols-[minmax(150px,1fr)] sm:auto-cols-[minmax(170px,1fr)] lg:grid-flow-row lg:grid-cols-4 gap-2 sm:gap-3 overflow-x-auto ${active ? 'compact-cards' : ''}`}>
          {cards.map((k) => (
            <button
              key={k.id}
              onClick={() => setFocus(focus === k.id ? 'all' : k.id)}
              aria-pressed={focus === k.id}
              className={`${active ? 'h-10 sm:h-10' : 'h-11 sm:h-14'} px-2.5 sm:px-3 rounded-xl sm:rounded-2xl flex items-center gap-2 sm:gap-3 text-left transition ${k.tone} ${focus === k.id ? `ring-2 ${k.on} bg-white` : 'hover:brightness-[0.98]'}`}
            >
              <span className={`${active ? 'w-7 h-7' : 'w-7 h-7 sm:w-9 sm:h-9'} rounded-lg sm:rounded-xl bg-white/70 flex items-center justify-center shrink-0`}>
                <k.Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
              </span>
              <span className="flex-1 min-w-0 text-[12.5px] sm:text-[14px] font-semibold text-slate-900 leading-tight">{k.label}</span>
              <span className={`${active ? 'text-[18px]' : 'text-[18px] sm:text-[24px]'} font-bold text-slate-900 tabular-nums`}>{k.n}</span>
            </button>
          ))}
        </div>
      </div>

      {storeErrors.length > 0 && !listError && (
        <div className="hidden md:block px-4 py-2 border-b border-amber-200 bg-amber-50 text-[12px] text-amber-800">
          No se cargaron los chats de {storeErrors.map((s) => s.name || 'una tienda').join(', ')}: {storeErrors[0].error}
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Conversation list */}
        <div className={`${activeKey ? 'hidden md:flex' : 'flex'} w-full md:w-[340px] shrink-0 border-r border-slate-200 flex-col min-h-0`}>
          <div className="px-4 pt-2.5 md:pt-4 pb-2.5 md:pb-3 border-b border-slate-100">
            <div className="hidden md:flex items-baseline justify-between">
              <h2 className="text-lg font-bold text-slate-900">Conversaciones</h2>
              <span className="text-[13px] text-slate-400">{filtered.length}</span>
            </div>
            <div className="flex items-center gap-2 md:mt-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[12px] font-semibold" role="group" aria-label="Orden de la lista">
              {(
                [
                  ['recent', 'Más recientes'],
                  ['priority', 'Prioridad'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} onClick={() => pickOrder(id)} aria-pressed={order === id} className={`h-8 px-2.5 md:px-3 rounded-md whitespace-nowrap ${order === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                  {label}
                </button>
              ))}
            </div>
              {(unreadChats > 0 || adv === 'unread') && (
                <button onClick={toggleUnread} aria-pressed={adv === 'unread'} className={`h-9 px-2.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${adv === 'unread' ? 'bg-[#25D366]/15 text-[#0F7A3A] ring-1 ring-[#25D366]' : 'text-slate-600 hover:bg-slate-100'}`}>
                  Sin leer
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#25D366] text-white text-[10px] font-bold inline-flex items-center justify-center">{unreadChats}</span>
                </button>
              )}
              {!(unreadChats > 0 || adv === 'unread') && <span className="md:hidden ml-auto text-[12px] text-slate-400 whitespace-nowrap">{filtered.length} chats</span>}
            </div>
            <p className={`mt-1.5 text-[12px] text-slate-500 ${focus === 'all' ? 'hidden md:block' : ''}`}>
              {focus === 'all' ? (order === 'recent' ? 'Arriba quien escribió más reciente.' : 'Primero lo que necesita a una persona.') : cards.find((k) => k.id === focus)?.label}
              {focus !== 'all' && (
                <button onClick={() => setFocus('all')} className="ml-2 font-semibold text-brand-blue">
                  Ver todas
                </button>
              )}
            </p>
          </div>

          <div className="flex-1 overflow-y-auto">
            {!loaded && (
              <Skeleton shape="rows" rows={8} className="px-3" />
            )}
            {listError && <p className="m-3 text-xs text-red-600 bg-red-50 rounded-xl p-3">No se pudieron cargar las conversaciones: {listError}</p>}
            {loaded && targets && !targets.length && <p className="p-6 text-center text-[13px] text-slate-500">Elige al menos una tienda en “Bandejas que ves”.</p>}
            {loaded && !listError && !!targets?.length && filtered.length === 0 && !(search.trim().length >= 3 && hits.list.length > 0) && (
              <div className="p-6 text-center text-[13px] text-slate-500">
                {conversations.length === 0
                  ? 'Aún no hay conversaciones. Aparecerán aquí cuando se envíe una confirmación de pedido o un cliente escriba a tu número de WhatsApp.'
                  : focus === 'help'
                    ? '¡Al día! Nadie está esperando a una persona.'
                    : focus === 'retake'
                      ? 'No hay chats para retomar.'
                      : adv === 'unread'
                        ? '¡Al día! No hay chats sin leer.'
                        : 'Sin resultados con estos filtros.'}
              </div>
            )}
            {filtered.map((c) => {
              const st = chatStatus(c, now, botOn(c), agentName(c));
              const help = needsHelp(c);
              const tagList = tagsOf(c).filter((t) => !sameAsOrder(t.name, c.order?.status));
              return (
                <div
                  key={c.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveKey(c.key)}
                  onKeyDown={(e) => e.key === 'Enter' && setActiveKey(c.key)}
                  className={`relative px-4 py-3.5 border-b border-slate-100 cursor-pointer transition border-l-[3px] ${help ? 'border-l-red-400' : 'border-l-transparent'} ${c.key === activeKey ? 'bg-blue-50/60' : 'hover:bg-slate-50'}`}
                >
                  <div className="flex items-start gap-2">
                    {st ? <st.Icon className={`w-4 h-4 mt-0.5 shrink-0 ${st.cls}`} /> : <ChannelMark id={c.id} className="w-4 h-4 mt-0.5 shrink-0" />}
                    <span className="flex-1 min-w-0 text-[15px] font-semibold text-slate-900 truncate">{c.name || phoneLabel(c.id)}</span>
                    <span className={`text-[12px] shrink-0 mt-0.5 ${c.unread_count > 0 ? 'text-[#1DA851] font-semibold' : 'text-slate-400'}`}>{lastActivity(c) ? `hace ${ago(order === 'priority' && help ? c.bot?.at || lastActivity(c) : lastActivity(c), now)}`.replace('hace ahora', 'ahora') : ''}</span>
                  </div>
                  {st && <p className={`mt-1 text-[11px] font-bold uppercase tracking-wide ${st.cls}`}>{st.label}</p>}
                  <div className="mt-0.5 flex items-end gap-2">
                    <p className="flex-1 min-w-0 text-[13px] text-slate-600 line-clamp-2">{reasonText(c)}</p>
                    {c.unread_count > 0 && <span className="text-[10px] font-bold bg-[#25D366] text-white rounded-full px-1.5 min-w-[18px] text-center shrink-0">{c.unread_count}</span>}
                  </div>
                  <div className="mt-2 flex items-center gap-1 flex-wrap">
                    {multi && <StoreChip id={c.org} name={storeName(c.org)} />}
                    {isSocialChat(c.id) && <ChannelMark id={c.id} className="w-4 h-4" />}
                    {c.ad && <AdChip ad={c.ad} />}
                    {c.order ? <OriginBadge order={c.order} /> : c.cart && <OriginBadge order={{ source: 'shopify_cart' }} />}
                    {(c.order?.productName || c.cart?.product) && (
                      <span title={c.order ? 'Producto del pedido' : 'Producto del carrito'} className="inline-flex items-center max-w-[150px] px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700">
                        <span className="truncate">📦 {c.order?.productName || c.cart?.product}</span>
                      </span>
                    )}
                    {c.order && <OrderChip status={c.order.status} />}
                    {tagList.slice(0, 3).map((t) => (
                      <TagChip key={t.id} tag={t} small />
                    ))}
                    {help && (
                      <span className="ml-auto h-8 px-3 rounded-lg bg-brand-blue text-white text-[13px] font-semibold inline-flex items-center gap-1">
                        Atender <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            {search.trim().length >= 3 && (
              <div className="border-t border-slate-200">
                <p className="px-4 pt-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
                  En los mensajes {hits.loading ? <Loader2 className="w-3 h-3 animate-spin" /> : `(${hits.list.length}${hits.list.length >= 80 ? '+' : ''})`}
                </p>
                {!hits.loading && !hits.list.length && <p className="px-4 pb-4 text-[13px] text-slate-500">Ningún mensaje dice “{search.trim()}”.</p>}
                {hits.list.map((h) => (
                  <button key={h.org + h.id} onClick={() => setActiveKey(h.key)} className={`w-full text-left px-4 py-2.5 border-b border-slate-100 hover:bg-slate-50 ${h.key === activeKey ? 'bg-blue-50/60' : ''}`}>
                    <span className="flex items-baseline gap-2">
                      <span className="flex-1 min-w-0 truncate text-[13px] font-semibold text-slate-900">{h.name || phoneLabel(h.conversationId)}</span>
                      <span className="text-[11px] text-slate-400 shrink-0">{new Date(h.at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' }).replace('.', '')}</span>
                    </span>
                    <span className="block text-[12px] text-slate-600 line-clamp-2">
                      {h.direction === 'out' && <span className="text-slate-400">Tú: </span>}
                      <Highlight text={h.text} q={search.trim()} />
                    </span>
                    {multi && <span className="block mt-1"><StoreChip id={h.org} name={storeName(h.org)} /></span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Thread */}
        <div className={`${activeKey ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0 min-h-0`}>
          {!active ? (
            <div className="flex-1 flex items-center justify-center text-[13px] text-slate-400 p-6 text-center">{activeKey && !loaded ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Selecciona una conversación'}</div>
          ) : (
            <>
              <div className="shrink-0 px-2 sm:px-4 py-2 border-b border-slate-100 flex items-center gap-2 bg-white">
                <button onClick={() => setActiveKey('')} className="md:hidden h-9 w-9 -ml-0.5 shrink-0 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100" aria-label="Volver a la lista">
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <p className="text-[15px] sm:text-[16px] font-bold text-slate-900 truncate">{active.name || phoneLabel(active.id)}</p>
                    <span className="hidden sm:inline-flex items-center gap-1 text-[12px] text-slate-500 shrink-0">
                      <ChannelMark id={active.id} className="w-3.5 h-3.5" /> {phoneLabel(active.id)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 min-w-0 overflow-hidden whitespace-nowrap">
                    <span className="sm:hidden inline-flex items-center gap-1 text-[12px] text-slate-500 shrink-0">
                      <ChannelMark id={active.id} className="w-3 h-3" /> {phoneLabel(active.id)}
                    </span>
                    {multi && <StoreChip id={active.org} name={storeName(active.org)} />}
                    {agentName(active) && <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 text-amber-800 shrink-0">Con {agentName(active)}</span>}
                    {tagsOf(active)
                      .filter((t) => !sameAsOrder(t.name, active.order?.status))
                      .map((t) => (
                        <TagChip key={t.id} tag={t} small />
                      ))}
                  </div>
                </div>
                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                  <span className="hidden lg:inline-flex">
                    <WindowChip left={left} />
                  </span>
                  <button onClick={() => setNewOrder(true)} title="Crear un pedido confirmado para este cliente" aria-label="Crear pedido" className="h-8 w-8 lg:w-auto lg:px-2.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 inline-flex items-center justify-center gap-1.5">
                    <ShoppingBag className="w-3.5 h-3.5" /> <span className="hidden lg:inline">Pedido</span>
                  </button>
                  {!isSocialChat(active.id) && (
                    <CallButton
                      phone={active.id}
                      name={active.name}
                      headers={hdr(active.org)}
                      label={<span className="hidden lg:inline">Llamar</span>}
                      className="h-8 w-8 lg:w-auto lg:px-2.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    />
                  )}
                  <AssignPicker agents={agents} assignee={active.assignee || null} onChange={assign} onManage={() => setManage('team')} />
                  <TagPicker tags={tags} selected={active.tags || []} onChange={saveConvTags} onManage={() => setManage('tags')} />
                  <button
                    onClick={togglePanel}
                    aria-pressed={panelShown}
                    title={panelShown ? 'Ocultar “Qué hacer” y “Venta”' : 'Ver “Qué hacer” y “Venta”'}
                    aria-label="Qué hacer y venta"
                    className={`h-8 w-8 rounded-lg border inline-flex items-center justify-center ${panelShown ? 'xl:bg-slate-900 xl:text-white xl:border-slate-900 border-slate-200 text-slate-600' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                  >
                    <PanelRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* One thin line of context: how the chat is doing, the ad it came from and the assistant */}
              {(active.ad || botInfo?.enabled || (activeStatus && !aiWorking(active, now, botOn(active)))) && (
                <div className={`shrink-0 px-3 sm:px-4 py-1.5 border-b flex items-center gap-2 text-[12px] min-w-0 ${active.bot?.paused ? 'bg-amber-50/60 border-amber-100' : 'bg-slate-50/80 border-slate-100'}`}>
                  {activeStatus && !aiWorking(active, now, botOn(active)) && (
                    <span className={`inline-flex items-center gap-1 font-semibold shrink-0 ${activeStatus.cls}`}>
                      <activeStatus.Icon className="w-3.5 h-3.5" /> {activeStatus.label}
                    </span>
                  )}
                  {active.ad && (
                    <button onClick={() => setAdOpen((v) => !v)} aria-expanded={adOpen} title="Ver el anuncio" className="min-w-0 inline-flex items-center gap-1.5 text-sky-900 hover:text-sky-700">
                      {active.ad.thumb ? <img src={active.ad.thumb} alt="" className="w-5 h-5 rounded object-cover shrink-0" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} /> : <Megaphone className="w-3.5 h-3.5 shrink-0" />}
                      <span className="truncate">
                        <span className="hidden sm:inline text-sky-900/60">{active.ad.via === 'order' ? 'Pedido del anuncio ' : 'Anuncio '}</span>
                        <strong className="font-semibold">{adName(active.ad)}</strong>
                      </span>
                      <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${adOpen ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                  {botInfo?.enabled && (
                    <span className={`min-w-0 inline-flex items-center gap-1 ${active.bot?.paused ? 'text-amber-900' : 'text-violet-800'}`} title={active.bot?.note || undefined}>
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {active.bot?.paused
                          ? `${botInfo.name} en pausa${active.bot.reason === 'handoff' ? ` · ${active.bot.note || 'pidió una persona'}` : active.bot.reason === 'limit' ? ' · límite del día' : ''}`
                          : `${botInfo.name} atiende${botInfo.mode === 'away' ? ' fuera de horario' : ''}`}
                      </span>
                    </span>
                  )}
                  {botInfo?.enabled && (
                    <button
                      onClick={() => setBotPaused(!active.bot?.paused)}
                      disabled={botBusy}
                      title={active.bot?.paused ? 'El asistente vuelve a responder este chat' : 'Respondes tú: el asistente se pausa en este chat'}
                      className={`ml-auto h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-50 ${active.bot?.paused ? 'bg-violet-600 text-white hover:bg-violet-700' : 'bg-white border border-violet-200 text-violet-800 hover:bg-violet-50'}`}
                    >
                      {botBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : active.bot?.paused ? <Sparkles className="w-3 h-3" /> : <Hand className="w-3 h-3" />}
                      {active.bot?.paused ? 'Devolver a la IA' : 'Tomar el control'}
                    </button>
                  )}
                </div>
              )}
              {adOpen && active.ad && <AdBanner ad={active.ad} />}

              {others.length > 0 && (
                <div className="shrink-0 px-4 py-1.5 bg-amber-50 border-b border-amber-100 text-[12px] text-amber-900">
                  {others.some((o) => o.typing) ? `✍️ ${others.filter((o) => o.typing).map((o) => o.name).join(' y ')} está escribiendo en este chat` : `👀 ${others.map((o) => o.name).join(' y ')} también tiene abierto este chat`}
                </div>
              )}
              <div ref={threadRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-slate-100/70 p-3 sm:p-4 space-y-2">
                {threadLoading && messages.length === 0 && (
                  <div className="flex justify-center py-6 text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" />
                  </div>
                )}
                {messages.map((m) => (
                  <div key={m.id} className={`flex ${m.direction === 'out' ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap break-words shadow-sm ${
                        m.direction === 'out' ? 'bg-blue-100/80 text-slate-800 rounded-br-md' : 'bg-white text-slate-800 rounded-bl-md'
                      }`}
                    >
                      {m.type === 'template' && <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 mb-0.5">Plantilla</p>}
                      {m.type === 'auto' && <p className="text-[10px] font-semibold uppercase tracking-wide text-violet-700 mb-0.5">Respuesta automática</p>}
                      {m.type === 'followup' && (
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-700 mb-0.5 flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> Seguimiento automático · IA
                        </p>
                      )}
                      {m.type === 'bot' && (
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-violet-700 mb-0.5 flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> {botInfo?.name || 'Asistente'} · IA
                        </p>
                      )}
                      {m.media ? (
                        <div className="space-y-1">
                          <MediaView m={m} />
                          {m.media.caption && <p>{m.media.caption}</p>}
                          {m.transcript && (
                            <p className="text-[12px] text-slate-600 bg-slate-50 rounded-lg px-2 py-1.5 border border-slate-100">
                              <span className="font-semibold text-slate-500">📝 Dijo: </span>
                              {m.transcript}
                            </p>
                          )}
                        </div>
                      ) : m.location ? (
                        <LocationView l={m.location} />
                      ) : (
                        m.body
                      )}
                      <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-400">
                        {m.by && <span className="font-medium text-slate-500">{m.by} ·</span>}
                        <span>{timeLabel(m.created_at)}</span>
                        <Ticks m={m} />
                      </div>
                      {m.status === 'failed' && m.error && <p className="mt-1 text-[11px] text-red-600">No enviado: {explainWaError(m.error)}</p>}
                      {m.status === 'failed' && active.order && !isSocialChat(active.id) && m.direction !== 'in' && !['image', 'video', 'audio', 'document'].includes(m.type) && (
                        <button onClick={openCustomerEditor} className="mt-1.5 h-7 px-2.5 rounded-lg bg-white border border-red-200 text-[11px] font-semibold text-red-700 hover:bg-red-50 inline-flex items-center gap-1">
                          <Pencil className="w-3 h-3" /> Corregir datos del cliente
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="shrink-0 border-t border-slate-100 p-2 sm:p-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-3 bg-white">
                {notConnected ? (
                  <p className="text-xs text-amber-800 bg-amber-50 rounded-xl px-3 py-2.5">
                    WhatsApp{multi ? ` de ${storeName(active.org)}` : ''} no está conectado: no se pueden enviar respuestas.{' '}
                    <Link href="/integrations?tab=whatsapp" className="font-semibold underline">
                      Ver cómo conectarlo
                    </Link>
                  </p>
                ) : !canReply ? (
                  <div className="text-xs text-slate-600 bg-slate-100 rounded-xl px-3 py-2.5 space-y-2">
                    <p>
                      {isSocialChat(active.id)
                        ? active.last_inbound_at
                          ? `Pasaron más de 24 horas desde el último mensaje: ${phoneLabel(active.id)} no deja escribirle hasta que la persona vuelva a escribir.`
                          : `La persona aún no ha respondido: ${phoneLabel(active.id)} solo deja escribirle cuando ella escriba.`
                        : active.last_inbound_at
                          ? 'Pasaron más de 24 horas desde el último mensaje del cliente: WhatsApp solo deja escribirle con una plantilla aprobada.'
                          : 'El cliente aún no ha escrito: WhatsApp solo deja iniciar la conversación con una plantilla aprobada.'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {active.order && PENDING_ORDER.includes(active.order.status) && wa?.confirmTemplate && (
                        <button onClick={sendTemplate} disabled={tplBusy} className="h-8 px-3 rounded-lg bg-[#25D366] hover:bg-[#1ebe5a] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60">
                          {tplBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <WhatsAppIcon className="w-3.5 h-3.5" />}
                          {otherPhone(active) ? `Enviar confirmación al número nuevo (${active.order.phone})` : `Enviar plantilla de confirmación (${active.order.orderNumber})`}
                        </button>
                      )}
                      {!isSocialChat(active.id) && (
                        <TemplatePicker
                          chatId={active.id}
                          headers={hdr(active.org)}
                          onSent={() => {
                            setTplMsg({ ok: true, text: 'Plantilla enviada. Cuando el cliente responda, se abre de nuevo la ventana de 24 horas.' });
                            loadMessages(active.key);
                            loadConversations();
                          }}
                        />
                      )}
                    </div>
                    {active.order && otherPhone(active) && (
                      <p className="text-amber-800">El teléfono del pedido se corrigió a {active.order.phone}: los mensajes nuevos van al chat de ese número.</p>
                    )}
                    {tplMsg && <p className={tplMsg.ok ? 'text-emerald-700' : 'text-red-600'}>{tplMsg.text}</p>}
                  </div>
                ) : (
                  <>
                    {sendError && <p className="mb-2 text-xs text-red-600">{sendError}</p>}
                    <div
                      className="relative flex flex-wrap 2xl:flex-nowrap items-end gap-1 sm:gap-1.5 rounded-2xl border border-slate-200 bg-white p-1 focus-within:ring-2 focus-within:ring-slate-900/10"
                      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
                      onDrop={(e) => {
                        // A file dragged onto the message box: same preview as the clip button.
                        const f = e.dataTransfer.files?.[0];
                        if (!f) return;
                        e.preventDefault();
                        setPastedFile({ file: f, n: Date.now() });
                      }}
                    >
                      {qr.open && (
                        <QuickReplyMenu
                          replies={replies}
                          query={slashQuery}
                          highlight={qr.highlight}
                          preview={fillReply}
                          onPick={pickReply}
                          onHover={(i) => setQr((s) => ({ ...s, highlight: i }))}
                          onManage={() => {
                            setQr({ open: false, slash: false, highlight: 0 });
                            setManage('replies');
                          }}
                          onClose={() => setQr({ open: false, slash: false, highlight: 0 })}
                        />
                      )}
                      <div className="flex items-end shrink-0 text-slate-500 [&>button]:!border-0 [&>button]:!h-10 [&>button]:!w-9 2xl:[&>button]:!w-10 [&>div>button]:!border-0 [&>div>button]:!h-10 [&>div>button]:!w-9 2xl:[&>div>button]:!w-10">
                      {!isSocialChat(active.id) && (
                        <ProductPhotos
                          chatId={active.id}
                          onError={setSendError}
                          onSent={async () => {
                            if (botInfo?.enabled || needsHelp(active)) patchActive({ bot: { paused: true, reason: 'human', note: null } });
                            await loadMessages(active.key);
                            loadConversations();
                          }}
                        />
                      )}
                      {!isSocialChat(active.id) && (
                        <ChatAttach
                          chatId={active.id}
                          incoming={pastedFile}
                          onError={setSendError}
                          onSent={async () => {
                            if (botInfo?.enabled || needsHelp(active)) patchActive({ bot: { paused: true, reason: 'human', note: null } });
                            await loadMessages(active.key);
                            loadConversations();
                          }}
                        />
                      )}
                      <button
                        onClick={() => setQr((s) => (s.open ? { open: false, slash: false, highlight: 0 } : { open: true, slash: false, highlight: 0 }))}
                        className={`h-10 w-10 shrink-0 rounded-xl border flex items-center justify-center transition ${qr.open ? 'bg-amber-50 border-amber-200 text-amber-600' : 'border-slate-200 text-slate-500 hover:text-amber-600 hover:bg-amber-50'}`}
                        aria-label="Respuestas rápidas"
                        title="Respuestas rápidas (o escribe /)"
                      >
                        <Zap className="w-4 h-4" />
                      </button>
                      {!isSocialChat(active.id) && (
                        <TemplatePicker
                          icon
                          chatId={active.id}
                          headers={hdr(active.org)}
                          onSent={() => {
                            setSendError(null);
                            loadMessages(active.key);
                            loadConversations();
                          }}
                        />
                      )}
                      <EmojiPicker
                        onPick={(emoji) => {
                          const el = inputRef.current;
                          const at = el ? el.selectionStart ?? text.length : text.length;
                          const end = el ? el.selectionEnd ?? at : at;
                          onTextChange(text.slice(0, at) + emoji + text.slice(end));
                          requestAnimationFrame(() => {
                            el?.focus();
                            el?.setSelectionRange(at + emoji.length, at + emoji.length);
                          });
                        }}
                      />
                      </div>
                      <textarea
                        ref={inputRef}
                        value={text}
                        onChange={(e) => onTextChange(e.target.value)}
                        onKeyDown={onKeyDown}
                        onPaste={(e) => {
                          // A copied image or screenshot: send it as a photo (text pastes as usual).
                          const f = Array.from(e.clipboardData?.files || []).find((x) => x.type.startsWith('image/'));
                          if (!f) return;
                          e.preventDefault();
                          setPastedFile({ file: f, n: Date.now() });
                        }}
                        rows={1}
                        enterKeyHint="enter"
                        placeholder="Mensaje…"
                        title="Enter envía, Shift+Enter salta de línea, / para respuestas rápidas"
                        className="order-first 2xl:order-none basis-full 2xl:basis-auto flex-1 min-w-0 resize-none text-[16px] sm:text-[14px] leading-snug bg-transparent px-2 py-2.5 min-h-[40px] max-h-40 focus:outline-none"
                      />
                      <button onClick={handleSend} disabled={!text.trim() || sending} aria-label="Enviar" className="ml-auto 2xl:ml-0 h-10 w-10 shrink-0 rounded-xl bg-brand-blue text-white flex items-center justify-center disabled:bg-slate-100 disabled:text-slate-400">
                        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {/* Qué hacer / Venta */}
        {active && panelShown && <div className="hidden xl:block w-[340px] shrink-0 border-l border-slate-200 p-4 overflow-y-auto">{panel}</div>}
        {active && orderOpen && (
          <div className="xl:hidden fixed inset-0 z-40 flex justify-end bg-slate-900/40" onMouseDown={(e) => e.target === e.currentTarget && setOrderOpen(false)}>
            <div className="w-full max-w-sm h-full bg-white p-4 overflow-y-auto relative">
              <button onClick={() => setOrderOpen(false)} className="absolute right-2 top-2 z-20 w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 flex items-center justify-center" aria-label="Cerrar">
                <X className="w-4 h-4" />
              </button>
              {panel}
            </div>
          </div>
        )}
      </div>
      {manage === 'tags' && <TagManager tags={tags.length || activeOrg ? tags : storeData[currentId]?.tags || []} onClose={() => setManage(null)} onSaved={() => loadConversations()} extra={<AutoTagBox onDone={() => loadConversations()} />} />}
      {manage === 'team' && <TeamManager onClose={() => setManage(null)} onSaved={() => loadConversations()} />}
      {manage === 'replies' && <QuickReplyManager replies={replies} onClose={() => setManage(null)} onSaved={setReplies} />}
      {newOrder && active && (
        <NewOrderModal
          prefill={{ name: active.name && !active.name.startsWith('@') ? active.name : '', phone: /^\d+$/.test(active.id) ? active.id : '', conversationId: active.id }}
          onClose={() => setNewOrder(false)}
          onCreated={() => loadConversations()}
        />
      )}
    </div>
  );
}
