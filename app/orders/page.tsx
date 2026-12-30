'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import StorePicker, { useInboxStores } from '@/components/crm/StorePicker';
import { fetchInboxStores, orderOrgHeaders, storeColor } from '@/lib/inbox-stores';
import Sidebar from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import LandingWizardModal from '@/components/landings/LandingWizardModal';
import { CALLABLE, CallButton } from '@/components/voice/CallButton';
import DropiOrderStatus from '@/components/orders/DropiOrderStatus';
import HokoOrderStatus from '@/components/orders/HokoOrderStatus';
import PregonaOrderStatus from '@/components/orders/PregonaOrderStatus';
import OrderEditor from '@/components/orders/OrderEditor';
import ShippingBox, { DataChangeBadge, ShipBadges } from '@/components/orders/ShippingBox';
import ChatPeek, { type ChatPeekHandle } from '@/components/orders/ChatPeek';
import OrderDate from '@/components/orders/OrderDate';
import RiskBox, { RiskBadge } from '@/components/orders/RiskBox';
import { orderRisks, riskKey, type RiskHistory } from '@/lib/risk';
import NoveltyBox from '@/components/orders/NoveltyBox';
import CopyForDropi from '@/components/orders/CopyForDropi';
import DropiBulkModal from '@/components/orders/DropiBulkModal';
import NewOrderModal from '@/components/orders/NewOrderModal';
import { WaFallbackBadge, WhatsAppOrderStatus, useNow, waFallbackPending } from '@/components/orders/WhatsAppOrderStatus';
import { logiStore } from '@/lib/store';
import { CLOUD_SYNC_EVENT, deleteOrders, loadOlderOrders, pullFromCloud, useOlderOrders } from '@/lib/cloud';
import { BASE_WANT, fetchOrdersPage, fetchRest, hasEnough, mergeFirstPage, ORDERS_HELD, type OrdersWant } from '@/lib/orders-sync';
import { parseSearch } from '@/lib/global-search';
import { OrderItem, OrderStatus } from '@/lib/types';
import {
  ShoppingBag,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  RotateCcw,
  Truck,
  MapPin,
  FileText,
  DollarSign,
  ChevronDown,
  Sparkles,
  Phone,
  Download,
  Trash2,
  Loader2,
  Plus,
  Copy,
  MapPinOff,
} from 'lucide-react';
import { downloadOrdersExcel } from '@/lib/orders-export';
import { OrderFilterBar } from '@/components/orders/OrderFilterBar';
import { useManager } from '@/components/account/ManagersOnly';
import { orderStatusName } from '@/lib/order-status';
import { OPEN_LINK_EVENT } from '@/lib/global-search';
import PhoneOrdersBar from '@/components/orders/PhoneOrdersBar';
import OrdersBoard from '@/components/orders/OrdersBoard';
import { BulkStatus, OrderStatusActions } from '@/components/orders/OrderStatusActions';
import { EMPTY_FILTERS, activeFilterCount, cleanSavedFilters, dateBounds, inTab, matchesBase, matchesShip, orderOrigin, type Origin, type OrderFilters } from '@/lib/order-filters';
import { ShipPlaceBadge, ShipTrack } from '@/components/orders/ShipPlace';
import { OriginBadge } from '@/components/orders/OriginBadge';

const ORIGIN_DETAIL: Record<Origin, string> = {
  landing: 'Registrado desde landing page',
  shopify: 'Pedido de la tienda Shopify',
  shopify_cart: 'Carrito abandonado de Shopify recuperado por WhatsApp',
  whatsapp_bot: 'Tomado por el asistente de WhatsApp',
  manual: 'Creado a mano por el equipo',
};

const FILTERS_KEY = 'lp_order_filters';
const VIEW_KEY = 'lp_orders_view';
const LIST_PAGE = 100; // orders shown in the list before "Ver más"

export default function OrdersPage() {
  const [localOrders, setLocalOrders] = useState<OrderItem[]>([]); // the session's store (synced cache)
  // Other stores chosen in "Todos los números": loaded from the server with their store named.
  const { stores, chosen, sel } = useInboxStores();
  const [extra, setExtra] = useState<Record<string, OrderItem[]>>({});
  const [extraError, setExtraError] = useState<string | null>(null);
  const multi = (stores?.length || 0) > 1;
  const currentStore = stores?.find((s) => s.current) || null;
  const others = useMemo(() => (chosen || []).filter((s) => !s.current), [chosen]);
  const othersRef = useRef(others);
  othersRef.current = others;
  const showCurrent = !stores || !stores.length || Boolean(chosen?.some((s) => s.current));
  const mainLoad = useOlderOrders();
  // A big store's panel holds its newest orders; further back when a date or "Cargar más" asks.
  const [want, setWant] = useState<OrdersWant>(BASE_WANT);
  const wantRef = useRef(want);
  wantRef.current = want;
  const extraTotals = useRef<Record<string, number>>({});
  const [extraLoading, setExtraLoading] = useState(false);
  const extraRef = useRef(extra);
  extraRef.current = extra;
  const extraSeq = useRef(0);
  // newestOnly: a timed refresh, the older orders already loaded stay.
  const loadExtra = useCallback(async (newestOnly = false) => {
    const list = othersRef.current;
    if (!list.length) {
      setExtraLoading(false);
      return setExtra({});
    }
    if (newestOnly && list.some((s) => !extraRef.current[s.id])) return; // the full load is still running
    const seq = newestOnly ? extraSeq.current : ++extraSeq.current;
    if (!newestOnly) setExtraLoading(true);
    const results = await Promise.allSettled(
      list.map((s) =>
        fetchOrdersPage(0, s.id)
          .then((first) => {
            extraTotals.current[s.id] = first.total;
            return newestOnly ? mergeFirstPage(extraRef.current[s.id] || [], first) : fetchRest(first, wantRef.current, s.id);
          })
          .then((all) => all.map((o) => ({ ...o, _org: s.id, _store: s.name }))),
      ),
    );
    if (othersRef.current !== list || seq !== extraSeq.current) return;
    if (!newestOnly) setExtraLoading(false);
    const next: Record<string, OrderItem[]> = {};
    const failed: string[] = [];
    results.forEach((r, i) => (r.status === 'fulfilled' ? (next[list[i].id] = r.value) : failed.push(list[i].name)));
    setExtra(next);
    setExtraError(failed.length ? `No se cargaron los pedidos de ${failed.join(', ')}.` : null);
  }, []);
  useEffect(() => {
    loadExtra();
  }, [others, loadExtra]);
  useEffect(() => {
    if (want === BASE_WANT) return;
    loadOlderOrders(want);
    if (Object.entries(extraRef.current).some(([id, list]) => !hasEnough(list, extraTotals.current[id] || 0, want))) loadExtra();
  }, [want, loadExtra]);
  // Older orders found in the database by the search ('' = this store).
  const [found, setFound] = useState<Record<string, OrderItem[]>>({});
  const orders = useMemo(() => {
    const mine = (list: OrderItem[]) => list.map((o) => (multi && currentStore ? { ...o, _store: currentStore.name } : o));
    const withFound = (list: OrderItem[], org: string) => {
      if (!found[org]?.length) return list;
      const have = new Set(list.map((o) => o.id));
      return [...list, ...found[org].filter((o) => !have.has(o.id))];
    };
    return [
      ...(showCurrent ? mine(withFound(localOrders, '')) : []),
      ...others.flatMap((s) => (extra[s.id] ? withFound(extra[s.id], s.id).map((o) => (o._org ? o : { ...o, _org: s.id, _store: s.name })) : [])),
    ];
  }, [localOrders, extra, found, others, showCurrent, multi, currentStore]);
  const reloadAll = () => {
    pullFromCloud();
    loadExtra();
    setSearchAgain((n) => n + 1);
    if (linked.current) openLinked();
  };
  const refreshNewest = () => {
    pullFromCloud({ newestOnly: true });
    loadExtra(true);
  };
  // Older orders still on their way: totals and the Excel wait for them.
  const loadingOlder = (showCurrent && mainLoad.loading) || extraLoading;
  // Stores with older orders that aren't here, and since when they are.
  const partial = useMemo(() => {
    const out: { org: string; total: number; held: number; oldest: number }[] = [];
    const look = (org: string, list: OrderItem[], total: number) => {
      if (list.length >= want.max && total > list.length) out.push({ org, total, held: list.length, oldest: Date.parse(list[list.length - 1].createdAt) });
    };
    if (showCurrent && !mainLoad.loading) look('', localOrders, mainLoad.total);
    if (!extraLoading) for (const s of others) if (extra[s.id]) look(s.id, extra[s.id], extraTotals.current[s.id] || 0);
    return out;
  }, [localOrders, extra, others, showCurrent, mainLoad.loading, mainLoad.total, extraLoading, want.max]);
  const partialKey = partial.map((p) => p.org || 'esta').join(',');
  const [filters, setFilters] = useState<OrderFilters>(EMPTY_FILTERS);
  // A date further back than what is here brings its orders.
  const bounds = dateBounds(filters);
  const dateFrom = (bounds[0] || bounds[1])?.getTime() ?? null;
  useEffect(() => {
    setWant((w) => (dateFrom === w.since || (dateFrom === null && w === BASE_WANT) ? w : { ...w, since: dateFrom }));
  }, [dateFrom]);
  const missing = partial.filter((p) => bounds[0] === null || p.oldest >= bounds[0].getTime());
  const [landingNames, setLandingNames] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  // /orders?q=<número> (from the "Nuevo pedido" notice) opens with that order searched.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('q');
    if (q) setSearchQuery(q.slice(0, 60));
  }, []);
  const [searchingOlder, setSearchingOlder] = useState(false);
  const [searchAgain, setSearchAgain] = useState(0);
  useEffect(() => {
    const q = searchQuery.trim();
    if (!partial.length || !parseSearch(q).valid) {
      setFound({});
      return setSearchingOlder(false);
    }
    setSearchingOlder(true);
    let off = false;
    const t = setTimeout(async () => {
      const got = await Promise.all(
        partial.map(async ({ org }) => {
          const res = await fetch(`/api/orders?q=${encodeURIComponent(q)}`, { cache: 'no-store', headers: org ? { 'x-kx-org': org } : {} });
          const d = await res.json().catch(() => ({}));
          return [org, res.ok && d.success ? (d.orders as OrderItem[]) : []] as const;
        }),
      ).catch(() => []);
      if (off) return;
      setFound(Object.fromEntries(got));
      setSearchingOlder(false);
    }, 400);
    return () => {
      off = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, partialKey, searchAgain]);
  const [selectedOrder, setSelectedOrder] = useState<OrderItem | null>(null);
  // /orders?pedido=<id>&org=<store> (the search in the header) opens that order, even if the list hasn't loaded it.
  const [linkError, setLinkError] = useState<string | null>(null);
  const linked = useRef<{ id: string; order: OrderItem | null } | null>(null);
  const openLinked = useCallback(async () => {
    const p = new URLSearchParams(window.location.search);
    const id = p.get('pedido');
    if (!id) return;
    const wanted = { id, order: null as OrderItem | null };
    if (linked.current?.id !== id) linked.current = wanted;
    setLinkError(null);
    try {
      const all = await fetchInboxStores();
      const store = all.find((s) => s.id === p.get('org'));
      const other = store && !store.current ? store : null;
      const res = await fetch(`/api/orders/${encodeURIComponent(id)}`, { cache: 'no-store', headers: orderOrgHeaders({ _org: other?.id }) });
      const d = await res.json().catch(() => ({}));
      if (linked.current?.id !== id) return; // closed, or another one was opened meanwhile
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      const order: OrderItem = { ...d.order, ...(other ? { _org: other.id } : {}), ...(store && all.length > 1 ? { _store: store.name } : {}) };
      linked.current = { id, order };
      setSelectedOrder(order);
    } catch (e: any) {
      if (linked.current?.id !== id) return;
      linked.current = null;
      setLinkError(`No se pudo abrir el pedido. ${e?.message || ''}`);
    }
  }, []);
  useEffect(() => {
    openLinked();
    window.addEventListener(OPEN_LINK_EVENT, openLinked);
    return () => window.removeEventListener(OPEN_LINK_EVENT, openLinked);
  }, [openLinked]);
  const closeOrder = () => {
    if (linked.current) window.history.replaceState(null, '', '/orders');
    linked.current = null;
    setSelectedOrder(null);
  };
  const peek = useRef<ChatPeekHandle>(null);
  const peekOn = (o: OrderItem) => ({
    onMouseMove: (e: React.MouseEvent<HTMLElement>) => peek.current?.props(o).onMouseMove?.(e),
    onMouseLeave: (e: React.MouseEvent<HTMLElement>) => peek.current?.props(o).onMouseLeave?.(e),
    onMouseDown: (e: React.MouseEvent<HTMLElement>) => peek.current?.props(o).onMouseDown?.(e),
  });
  const [bulkMsg, setBulkMsg] = useState<string | null>(null);
  const [dropiBulk, setDropiBulk] = useState(false);
  const [phoneFilters, setPhoneFilters] = useState(false); // on a phone the filters open with a button
  const [newOrder, setNewOrder] = useState(false);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  // Deleting: checked rows, and the ids waiting for confirmation.
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // List or board (remembered in this browser).
  const [view, setView] = useState<'list' | 'board'>('list');
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === 'board') setView('board');
    } catch {}
  }, []);
  const changeView = (v: 'list' | 'board') => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  };

  const refreshData = () => setLocalOrders(logiStore.getOrders());
  // Keep the open detail in step with the latest data.
  useEffect(() => {
    setSelectedOrder((cur) => (cur ? orders.find((o) => o.id === cur.id && o._org === cur._org) || (linked.current?.id === cur.id ? cur : null) : cur));
  }, [orders]);

  // Remember the last filters used in this browser.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(FILTERS_KEY);
      if (saved) setFilters(cleanSavedFilters(JSON.parse(saved)));
    } catch {}
  }, []);
  const changeFilters = (f: OrderFilters) => {
    setFilters(f);
    try {
      localStorage.setItem(FILTERS_KEY, JSON.stringify(f));
    } catch {}
  };

  useEffect(() => {
    const readLandings = () => setLandingNames(Object.fromEntries(logiStore.getLandings().map((l) => [l.id, l.productName || l.title || l.slug])));
    readLandings();
    window.addEventListener(CLOUD_SYNC_EVENT, readLandings);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, readLandings);
  }, []);

  useEffect(() => {
    refreshData();
    // Re-read when fresh data arrives from Supabase.
    window.addEventListener(CLOUD_SYNC_EVENT, refreshData);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, refreshData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // While an AI call is running, refresh from the server so its result shows up by itself.
  const anyCalling = orders.some((o) => o.status === 'calling');
  useEffect(() => {
    if (!anyCalling) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') refreshNewest();
    }, 10000);
    return () => clearInterval(t);
  }, [anyCalling]);

  // While a WhatsApp fallback template is waiting: tick the countdowns and refresh every 30 s
  // (the refresh also sends overdue templates if the scheduled task hasn't).
  const anyWaPending = orders.some(waFallbackPending);
  const now = useNow(anyWaPending);
  useEffect(() => {
    if (!anyWaPending) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') refreshNewest();
    }, 30000);
    return () => clearInterval(t);
  }, [anyWaPending]);

  const toggleChecked = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const { can } = useManager(); // only the owner and admins of each store delete its orders
  const askDelete = (ids: string[]) => {
    setDeleteError(null);
    setConfirmIds(ids);
  };

  const handleConfirmDelete = async () => {
    if (!confirmIds) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      // Each store deletes its own orders.
      const byId = new Map(orders.map((o) => [o.id, o]));
      if (selectedOrder) byId.set(selectedOrder.id, selectedOrder); // opened from the search, maybe not in the list
      const mine = confirmIds.filter((id) => !byId.get(id)?._org);
      const groups: Record<string, string[]> = {};
      confirmIds.forEach((id) => {
        const org = byId.get(id)?._org;
        if (org) (groups[org] ||= []).push(id);
      });
      await deleteOrders(mine);
      for (const [org, ids] of Object.entries(groups)) {
        const res = await fetch('/api/orders', { method: 'DELETE', headers: { 'Content-Type': 'application/json', 'x-kx-org': org }, body: JSON.stringify({ ids }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.success) throw new Error(d.error || `No se pudieron eliminar los pedidos (HTTP ${res.status}).`);
      }
      if (Object.keys(groups).length) loadExtra();
      const gone = new Set(confirmIds);
      setChecked((prev) => new Set(Array.from(prev).filter((id) => !gone.has(id))));
      if (selectedOrder && gone.has(selectedOrder.id)) closeOrder();
      setConfirmIds(null);
      refreshData();
    } catch (e: any) {
      setDeleteError(e?.message || 'No se pudieron eliminar los pedidos.');
    } finally {
      setDeleting(false);
    }
  };

  // Orders that may come back, judged with the store's whole history.
  const [history, setHistory] = useState<Record<string, RiskHistory>>({});
  useEffect(() => {
    let off = false;
    partial.forEach(async ({ org }) => {
      const res = await fetch('/api/orders/facts?kind=risk', { cache: 'no-store', headers: org ? { 'x-kx-org': org } : {} }).catch(() => null);
      const d = res?.ok ? await res.json().catch(() => null) : null;
      if (!off && d?.success) setHistory((h) => ({ ...h, [org]: d.history }));
    });
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partialKey]);
  const risks = useMemo(() => orderRisks(orders, history), [orders, history]);
  const pick = (f: OrderFilters) => {
    const range = dateBounds(f);
    const base = orders.filter((o) => matchesBase(o, f, searchQuery, range) && (!f.risk || risks.has(riskKey(o))));
    // The board has no status tab: its columns are the statuses.
    return { base, list: base.filter((o) => (view === 'board' || inTab(o, f.status)) && matchesShip(o, f.ship)) };
  };
  const searching = Boolean(searchQuery.trim());
  const picked = pick(filters);
  // Someone looking for an order must find it: if the filters left on (they are remembered) hide every match, the search looks in all orders.
  const everywhere = searching && !picked.list.length ? pick(EMPTY_FILTERS) : null;
  const pastFilters = Boolean(everywhere?.list.length);
  const { base: baseOrders, list: filteredOrders } = pastFilters ? everywhere! : picked;
  const usedFilters = pastFilters ? EMPTY_FILTERS : filters;
  // The list shows them in parts (thousands of rows would freeze the page). "Select all" takes only the rows shown.
  const [shown, setShown] = useState(LIST_PAGE);
  useEffect(() => setShown(LIST_PAGE), [filters, searchQuery]);
  const listOrders = filteredOrders.slice(0, shown);
  const visibleChecked = filteredOrders.filter((o) => checked.has(o.id));
  const allVisibleChecked = listOrders.length > 0 && listOrders.every((o) => checked.has(o.id));
  const toggleAllVisible = () =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (allVisibleChecked) listOrders.forEach((o) => next.delete(o.id));
      else listOrders.forEach((o) => next.add(o.id));
      return next;
    });

  const storeTag = (o: OrderItem) =>
    o._store ? <span className={`text-[10px] font-semibold font-sans px-1.5 py-0.5 rounded max-w-[120px] truncate ${storeColor(o._org || currentStore?.id || '')}`}>{o._store}</span> : null;

  const getStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case 'confirmed_by_voice':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'pending_call':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/15">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'calling':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-blue-50 text-blue-700 border border-blue-200 animate-pulse">
            <Phone className="w-3.5 h-3.5 text-blue-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'needs_review':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-600/15">
            <AlertCircle className="w-3.5 h-3.5 text-indigo-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'retry_scheduled':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-purple-50 text-purple-700 ring-1 ring-inset ring-purple-600/15">
            <RotateCcw className="w-3.5 h-3.5 text-purple-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'unanswered':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-600/15">
            <Phone className="w-3.5 h-3.5 text-orange-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'shipped':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/15">
            <Truck className="w-3.5 h-3.5 text-sky-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'admitted':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-cyan-50 text-cyan-800 ring-1 ring-inset ring-cyan-600/15">
            <Truck className="w-3.5 h-3.5 text-cyan-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-green-50 text-green-700 ring-1 ring-inset ring-green-600/15">
            <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'returned':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-600/15">
            <RotateCcw className="w-3.5 h-3.5 text-orange-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/15">
            <XCircle className="w-3.5 h-3.5 text-red-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'duplicate':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15">
            <Copy className="w-3.5 h-3.5 text-slate-500" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      case 'no_coverage':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-fuchsia-50 text-fuchsia-700 ring-1 ring-inset ring-fuchsia-600/15">
            <MapPinOff className="w-3.5 h-3.5 text-fuchsia-600" />
            <span>{orderStatusName(status)}</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap bg-slate-100 text-slate-700">
            <span>{orderStatusName(status)}</span>
          </span>
        );
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar onOpenWizard={() => setIsWizardOpen(true)} />

      <div className="flex-1 flex flex-col min-w-0">
        <Header onOpenWizard={() => setIsWizardOpen(true)} title="Pedidos" />

        <main className={`px-4 sm:px-6 lg:px-8 py-4 md:py-6 lg:py-8 space-y-3 md:space-y-6 ${view === 'board' ? 'max-w-none' : 'max-w-[1280px]'} mx-auto w-full min-w-0`}>
          {/* Intro + filters */}
          <div className="flex flex-col gap-3">
            <div>
              {stores && multi && <StorePicker stores={stores} sel={sel} className="md:mb-3" />}
              <p className="hidden md:block text-sm text-slate-500">Pedidos contraentrega: revisa confirmaciones, direcciones y el estado de cada uno.</p>
            </div>
            <PhoneOrdersBar
              search={searchQuery}
              onSearch={setSearchQuery}
              filterCount={activeFilterCount(filters)}
              filtersOpen={phoneFilters}
              onToggleFilters={() => setPhoneFilters((v) => !v)}
              onNew={() => setNewOrder(true)}
              view={view}
              onView={changeView}
              onExcel={() => downloadOrdersExcel(filteredOrders)}
              excelDisabled={filteredOrders.length === 0 || loadingOlder}
              excelHint={loadingOlder ? 'Espera a que carguen todos' : undefined}
              onDropi={() => setDropiBulk(true)}
            />
            <div className="hidden md:flex flex-wrap gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 self-start sm:self-auto" role="tablist" aria-label="Vista">
                {(
                  [
                    ['list', 'Lista'],
                    ['board', 'Tablero'],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    role="tab"
                    aria-selected={view === k}
                    onClick={() => changeView(k)}
                    className={`h-8 px-3 rounded-md text-[13px] font-medium transition ${view === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <label className="relative">
                <span className="sr-only">Buscar pedidos</span>
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  placeholder="Buscar pedido, cliente, teléfono o guía"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full sm:w-72 h-9 text-sm bg-white border border-slate-200 rounded-lg pl-9 pr-3 text-slate-700 outline-none focus:border-brand-navy/40 focus:ring-4 focus:ring-brand-navy/10 transition"
                />
              </label>
              <button
                type="button"
                onClick={() => downloadOrdersExcel(filteredOrders)}
                disabled={filteredOrders.length === 0 || loadingOlder}
                title={loadingOlder ? 'Espera a que carguen todos los pedidos' : 'Descarga los pedidos que ves en la tabla (con los filtros aplicados)'}
                className="h-9 px-3 text-sm font-medium whitespace-nowrap shrink-0 bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Download className="w-4 h-4" />
                Descargar Excel
              </button>
              <button
                type="button"
                onClick={() => setNewOrder(true)}
                className="h-9 px-3 text-sm font-semibold whitespace-nowrap shrink-0 bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition"
              >
                <Plus className="w-4 h-4" />
                Nuevo pedido
              </button>
              <button
                type="button"
                onClick={() => setDropiBulk(true)}
                title="Pedidos confirmados en el Excel de carga masiva de Dropi"
                className="h-9 px-3 text-sm font-medium whitespace-nowrap shrink-0 bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 transition"
              >
                <Truck className="w-4 h-4" />
                Para Dropi
              </button>
            </div>
          </div>

          {linkError && <p className="text-sm text-red-600">{linkError}</p>}
          {extraError && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2">{extraError}</p>}

          {loadingOlder && (
            <p role="status" className="flex items-center gap-2 text-[13px] text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Cargando más pedidos. Los totales se completan en unos segundos.
            </p>
          )}
          {!loadingOlder && missing.length > 0 && !searchQuery.trim() && (
            <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-slate-600">
              <span>
                Ves los {missing.reduce((n, p) => n + p.held, 0).toLocaleString('es-CO')} pedidos más recientes, desde el{' '}
                {new Date(Math.max(...missing.map((p) => p.oldest))).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}. Los totales y el Excel cuentan solo estos: elige una fecha para ver un periodo completo.
              </span>
              <button type="button" onClick={() => setWant((w) => ({ ...w, max: Math.max(w.max, ...missing.map((p) => p.held)) + ORDERS_HELD }))} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50">
                Cargar más
              </button>
            </div>
          )}
          {searchingOlder && (
            <p role="status" className="flex items-center gap-2 text-[13px] text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Buscando también en los pedidos anteriores…
            </p>
          )}
          {!loadingOlder && showCurrent && mainLoad.error && (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2">
              No se cargaron todos los pedidos: los totales pueden estar incompletos.{' '}
              <button type="button" onClick={reloadAll} className="font-semibold underline">
                Reintentar
              </button>
            </p>
          )}

          <OrderFilterBar all={orders} base={baseOrders} filters={usedFilters} onChange={changeFilters} landingNames={landingNames} hideStatus={view === 'board'} phoneOpen={phoneFilters} riskCount={risks.size} />

          {pastFilters && (
            <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-sky-50 border border-sky-100 px-4 py-2 text-[13px] text-sky-900">
              <span>Los filtros que tenías puestos escondían lo que buscas, así que te mostramos los resultados de todos tus pedidos.</span>
              <button type="button" onClick={() => changeFilters({ ...EMPTY_FILTERS })} className="font-semibold underline hit">
                Quitar los filtros
              </button>
            </p>
          )}

          {view === 'board' && <OrdersBoard orders={filteredOrders} foundFirst={searching} risks={risks} landingNames={landingNames} onOpen={setSelectedOrder} hover={peekOn} onChanged={() => (refreshData(), loadExtra())} currentStoreId={currentStore?.id} />}

          {view === 'list' && bulkMsg && (
            <p className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 border border-emerald-100 px-4 py-2 text-[13px] text-emerald-800">
              {bulkMsg}
              <button type="button" onClick={() => setBulkMsg(null)} className="text-emerald-700/70 hover:text-emerald-900" aria-label="Cerrar">
                ✕
              </button>
            </p>
          )}
          {view === 'list' && visibleChecked.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] max-md:sticky max-md:top-[72px] max-md:z-10 max-md:shadow-md">
              <span className="text-sm text-slate-700">
                {visibleChecked.length} {visibleChecked.length === 1 ? 'pedido seleccionado' : 'pedidos seleccionados'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <BulkStatus
                  orders={visibleChecked}
                  onDone={(msg) => {
                    setBulkMsg(msg);
                    setChecked(new Set());
                    reloadAll();
                  }}
                />
                <button
                  type="button"
                  onClick={() => setChecked(new Set())}
                  className="h-8 px-3 text-[13px] font-medium rounded-lg text-slate-600 hover:bg-slate-100 transition"
                >
                  Quitar selección
                </button>
                {visibleChecked.every((o) => can(o._org)) && (
                  <button
                    type="button"
                    onClick={() => askDelete(visibleChecked.map((o) => o.id))}
                    className="h-8 px-3 text-[13px] font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white inline-flex items-center gap-1.5 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Phone: one card per order (the table doesn't fit). */}
          <div className={`${view === 'list' ? '' : 'hidden'} md:hidden space-y-2`}>
            {filteredOrders.length === 0 && <p className="py-10 text-center text-sm text-slate-500">No hay pedidos con estos filtros.</p>}
            {listOrders.map((order) => (
              <div
                key={`${order._org || ""}|${order.id}`}
                onClick={() => setSelectedOrder(order)}
                className={`bg-white rounded-2xl border p-3.5 active:bg-slate-50 ${checked.has(order.id) ? 'border-brand-blue/40' : 'border-slate-200/80'}`}
              >
                <div className="flex items-start gap-3">
                  {/* The whole corner answers to the finger, not just the box. */}
                  <label onClick={(e) => e.stopPropagation()} className="-m-3.5 mr-[-14px] p-3.5 shrink-0">
                    <input
                      type="checkbox"
                      aria-label={`Seleccionar pedido ${order.orderNumber}`}
                      checked={checked.has(order.id)}
                      onChange={() => toggleChecked(order.id)}
                      className="block w-5 h-5 rounded border-slate-300"
                    />
                  </label>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-slate-900 truncate">{order.customerName}</p>
                      <p className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">${order.totalAmount.toLocaleString('es-CO')}</p>
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      {order.city} · {order.comboName}
                    </p>
                    <OrderDate iso={order.createdAt} className="block text-xs text-slate-600" />
                    <p className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-1.5">
                      {order.orderNumber} <OriginBadge order={order} /> {storeTag(order)} <ShipBadges order={order} /> <RiskBadge risk={risks.get(riskKey(order))} /> <DataChangeBadge order={order} risk={risks.get(riskKey(order))} />
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex flex-col items-start">
                        {getStatusBadge(order.status)}
                        <ShipPlaceBadge order={order} className="mt-1" />
                        <WaFallbackBadge order={order} now={now} />
                      </div>
                      {CALLABLE.includes(order.status) && (
                        <div onClick={(e) => e.stopPropagation()}>
                          <CallButton order={order} onCalled={reloadAll} />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className={`hidden ${view === 'list' ? 'md:block' : ''} bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-200/80 text-xs text-slate-500">
                    <th className="py-3 pl-5 pr-1 w-8">
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos los pedidos visibles"
                        checked={allVisibleChecked}
                        onChange={toggleAllVisible}
                        className="w-4 h-4 rounded border-slate-300 align-middle cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-3 font-medium">Pedido</th>
                    <th className="py-3 px-3 font-medium">Cliente</th>
                    <th className="py-3 px-3 font-medium hidden md:table-cell">Destino</th>
                    <th className="py-3 px-3 font-medium hidden lg:table-cell">Producto</th>
                    <th className="py-3 px-3 font-medium text-right">Total</th>
                    <th className="py-3 px-3 font-medium">Estado</th>
                    <th className="py-3 px-5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-sm text-slate-500">No hay pedidos con estos filtros.</td>
                    </tr>
                  )}
                  {listOrders.map((order) => (
                    <tr
                      key={`${order._org || ""}|${order.id}`}
                      onClick={() => setSelectedOrder(order)}
                      {...peekOn(order)}
                      className={`transition cursor-pointer ${checked.has(order.id) ? 'bg-slate-50' : 'hover:bg-slate-50/70'}`}
                    >
                      <td className="py-3.5 pl-5 pr-1" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar pedido ${order.orderNumber}`}
                          checked={checked.has(order.id)}
                          onChange={() => toggleChecked(order.id)}
                          className="w-4 h-4 rounded border-slate-300 align-middle cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[13px] text-slate-500 whitespace-nowrap">
                        {order.orderNumber}
                        <OrderDate iso={order.createdAt} className="block font-sans text-xs text-slate-600" />
                        <div className="mt-1 flex flex-wrap gap-1 font-sans">
                          <OriginBadge order={order} />
                          {storeTag(order)}
                          <ShipBadges order={order} /> <RiskBadge risk={risks.get(riskKey(order))} /> <DataChangeBadge order={order} risk={risks.get(riskKey(order))} />
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-medium text-slate-900 whitespace-nowrap">{order.customerName}</p>
                        <p className="text-xs text-slate-500">{order.phone}</p>
                      </td>
                      <td className="py-3.5 px-3 hidden md:table-cell">
                        <p className="text-slate-800">{order.city}</p>
                        <p className="text-xs text-slate-400">{order.department}</p>
                      </td>
                      <td className="py-3.5 px-3 hidden lg:table-cell max-w-[260px]">
                        <p className="text-slate-800 truncate">{order.comboName}</p>
                        <p className="text-xs text-slate-400 truncate">{order.productName}</p>
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        ${order.totalAmount.toLocaleString('es-CO')}
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="flex flex-col items-start">
                          {getStatusBadge(order.status)}
                          <ShipPlaceBadge order={order} className="mt-1" />
                          <WaFallbackBadge order={order} now={now} />
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <CallButton order={order} onCalled={reloadAll} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {view === 'list' && filteredOrders.length > listOrders.length && (
            <div className="text-center">
              <button type="button" onClick={() => setShown((n) => n + LIST_PAGE)} className="h-10 px-4 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50">
                Ver {Math.min(LIST_PAGE, filteredOrders.length - listOrders.length)} más
              </button>
              <p className="mt-1.5 text-xs text-slate-400">
                {listOrders.length.toLocaleString('es-CO')} de {filteredOrders.length.toLocaleString('es-CO')} pedidos
              </p>
            </div>
          )}
        </main>
      </div>

      {/* Order Detail Modal */}
      {newOrder && <NewOrderModal onClose={() => setNewOrder(false)} onCreated={() => pullFromCloud()} />}
      {dropiBulk && <DropiBulkModal orders={localOrders} risks={risks} onClose={() => setDropiBulk(false)} onDone={() => pullFromCloud()} />}
      <ChatPeek ref={peek} />
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 ring-1 ring-inset ring-slate-600/15 max-h-[92vh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <span className="text-base font-semibold text-slate-900">
                  Pedido {selectedOrder.orderNumber}
                </span>
                <p className="text-xs text-slate-400">
                  {selectedOrder._store ? <span className={`mr-1.5 px-1.5 py-0.5 rounded font-medium ${storeColor(selectedOrder._org || currentStore?.id || '')}`}>{selectedOrder._store}</span> : null}
                  {ORIGIN_DETAIL[orderOrigin(selectedOrder)]} · <OrderDate iso={selectedOrder.createdAt} className="text-slate-600" />
                </p>
              </div>
              <button
                onClick={closeOrder}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center"
                aria-label="Cerrar"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <OrderStatusActions order={selectedOrder} onChanged={reloadAll} />
              <RiskBox order={selectedOrder} risk={risks.get(riskKey(selectedOrder))} onChanged={reloadAll} />
              <OrderEditor order={selectedOrder} onSaved={reloadAll} />
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl">
                <div>
                  <span className="text-slate-500 text-xs font-medium">Cliente</span>
                  <p className="font-bold text-slate-900">{selectedOrder.customerName}</p>
                  <p className="text-slate-500">{selectedOrder.phone}</p>
                </div>
                <div>
                  <span className="text-slate-500 text-xs font-medium">Total a Cobrar</span>
                  <p className="font-semibold text-slate-900 text-sm">
                    ${selectedOrder.totalAmount.toLocaleString()} COP
                  </p>
                  <p className="text-[11px] text-emerald-600 font-semibold">Pago Contraentrega</p>
                </div>
              </div>

              <div>
                <span className="text-slate-500 text-xs font-medium">Dirección Exacta</span>
                <p className="font-semibold text-slate-800">{selectedOrder.address}</p>
                <p className="text-slate-500">{selectedOrder.city}, {selectedOrder.department}</p>
                {selectedOrder.notes && (
                  <p className="mt-1 text-amber-700 bg-amber-50 p-2 rounded border border-amber-200 text-xs">
                    Nota del cliente: {selectedOrder.notes}
                  </p>
                )}
              </div>

              {selectedOrder.source === 'whatsapp_bot' && (
                <p className="text-xs font-medium text-violet-700 bg-violet-50 border border-violet-100 rounded-lg px-3 py-2">
                  ✨ Pedido tomado por el asistente de WhatsApp (el cliente confirmó el resumen en el chat).
                </p>
              )}

              {selectedOrder.source === 'shopify' && (
                <p className="text-xs font-medium text-[#3F6B28] bg-[#5E8E3E]/10 border border-[#5E8E3E]/20 rounded-lg px-3 py-2">
                  🛍️ Pedido hecho directamente en la tienda Shopify.
                </p>
              )}

              {selectedOrder.source === 'shopify_cart' && (
                <p className="text-xs font-medium text-[#3F6B28] bg-[#5E8E3E]/10 border border-[#5E8E3E]/20 rounded-lg px-3 py-2">
                  🛒 Carrito abandonado de Shopify: el cliente lo confirmó por WhatsApp.{selectedOrder.status === 'needs_review' ? ' Falta completar la dirección.' : ''}
                </p>
              )}
              <WhatsAppOrderStatus order={selectedOrder} onSent={reloadAll} />
              <CopyForDropi order={selectedOrder} defaultOpen={!selectedOrder.inDropi && !selectedOrder.dropi?.orderId} />
              <DropiOrderStatus order={selectedOrder} onSent={reloadAll} />
              <HokoOrderStatus order={selectedOrder} onSent={reloadAll} />
              <PregonaOrderStatus order={selectedOrder} onSent={reloadAll} />
              <ShipTrack order={selectedOrder} />
              <ShippingBox order={selectedOrder} onChanged={reloadAll} />
              <NoveltyBox order={selectedOrder} onChanged={reloadAll} />

              {(selectedOrder.callNotes || selectedOrder.previousAddress) && (
                <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-100 space-y-1">
                  <span className="text-indigo-700 text-xs font-semibold">Llamada IA</span>
                  {selectedOrder.callNotes && <p className="text-slate-700">{selectedOrder.callNotes}</p>}
                  {selectedOrder.previousAddress && (
                    <p className="text-slate-500">
                      El cliente corrigió la dirección. Antes: <span className="line-through">{selectedOrder.previousAddress}</span>
                    </p>
                  )}
                </div>
              )}

              <div>
                <span className="text-slate-500 text-xs font-medium">Campaña de Atribución</span>
                <p className="font-mono text-xs text-slate-600">
                  UTM: {selectedOrder.utmSource || 'directo'} / {selectedOrder.utmCampaign || 'general'}
                </p>
                {selectedOrder.adId && (
                  <p className="text-xs text-sky-800 mt-1">
                    📣 {selectedOrder.adChannel === 'whatsapp' ? 'Chat desde el anuncio' : 'Anuncio'}: {selectedOrder.adHeadline || selectedOrder.adId}{' '}
                    <span className="font-mono text-slate-400">({selectedOrder.adId})</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <CallButton order={selectedOrder} variant="wide" onCalled={reloadAll} />
              {can(selectedOrder._org) && (
                <button
                  onClick={() => askDelete([selectedOrder.id])}
                  className="h-10 px-4 border border-red-200 text-red-600 hover:bg-red-50 font-semibold text-sm rounded-xl transition flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Eliminar</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      {confirmIds && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div role="alertdialog" aria-modal="true" className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4">
            <div className="w-11 h-11 rounded-xl bg-red-50 text-red-600 flex items-center justify-center">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {confirmIds.length === 1 ? '¿Eliminar este pedido?' : `¿Eliminar ${confirmIds.length} pedidos?`}
              </h3>
              <p className="text-sm text-slate-500 mt-1">
                Se borrarán para siempre del panel y de la base de datos. No se puede deshacer. Si los necesitas, descárgalos antes en Excel.
              </p>
            </div>
            {deleteError && <p className="text-xs text-red-600 bg-red-50 rounded-lg p-2.5">{deleteError}</p>}
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmIds(null)}
                disabled={deleting}
                className="flex-1 h-10 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-semibold transition disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="flex-1 h-10 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}

      <LandingWizardModal
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
        onGenerated={() => refreshData()}
      />
    </div>
  );
}
