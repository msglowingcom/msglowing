import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  CheckCircle2,
  MapPin,
  MessageCircle,
  MessageSquare,
  PackageCheck,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Truck,
  UserCheck,
  Wand2,
} from 'lucide-react';
import {
  DEFAULT_OPERATIONS_SETTINGS,
  OperationsSettings,
  ORDER_STATUS_META,
  Order,
  OrderStatus,
} from '../../types';
import {
  buildSmsUrl,
  buildWhatsAppUrl,
  fillWhatsAppTemplate,
  formatRs,
} from '../../utils/formatters';
import { isValidSmsProxyUrl, sendSmsViaProxy } from '../../lib/smsService';
import {
  batchSyncKoombiyoDispatch,
  bulkTransitionOrders,
  transitionOrderStatus,
} from '../../lib/firestoreService';
import {
  KoombiyoCity,
  KoombiyoCustomerSuccessRate,
  KoombiyoDistrict,
  KoombiyoOrderPayload,
  KoombiyoPendingReturn,
  KoombiyoPodFormat,
  KoombiyoTimelineEvent,
  addKoombiyoBulkOrders,
  addKoombiyoOrder,
  fetchKoombiyoActiveWaybills,
  fetchKoombiyoCities,
  fetchKoombiyoCustomerSuccessRate,
  fetchKoombiyoDistricts,
  fetchKoombiyoOrderDetails,
  fetchKoombiyoOrderTimeline,
  fetchKoombiyoPendingReturns,
  isKoombiyoConfigured,
  markKoombiyoReturnReceived,
  matchCityOption,
  matchDistrictId,
  resolveKoombiyoProxyUrl,
  testKoombiyoConnection,
} from '../../lib/koombiyoService';
import { PodPrintModal } from './PodPrintModal';

const KOOMBIYO_SENT_KEY = 'ms_glowing_koombiyo_sent_v1';
const SMS_SENT_STORAGE_KEY = 'ms_glowing_sms_sent_v1';
const WA_SENT_STORAGE_KEY = 'ms_glowing_wa_sent_v1';

interface KoombiyoRowOverride {
  waybillId?: string;
  districtId?: string;
  cityId?: string;
  cityName?: string;
  postalCode?: string;
}

function loadSentMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KOOMBIYO_SENT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadBoolMap(storageKey: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function formatReadableValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

interface KoombiyoViewProps {
  orders: Order[];
  opsSettings: OperationsSettings;
  shopName: string;
  isAdmin: boolean;
  onOpenSettings: () => void;
  onOpenSmsTab: () => void;
  onOpenWhatsAppTab: () => void;
  onOrdersSynced?: () => Promise<void> | void;
  onNotify: (text: string, tone: 'success' | 'error' | 'info') => void;
}

export function KoombiyoView({
  orders,
  opsSettings,
  shopName,
  isAdmin,
  onOpenSettings,
  onOpenSmsTab,
  onOpenWhatsAppTab,
  onOrdersSynced,
  onNotify,
}: KoombiyoViewProps) {
  const proxyUrl = resolveKoombiyoProxyUrl(opsSettings);
  const configured = isKoombiyoConfigured(opsSettings);
  const smsProxyUrl = (opsSettings.smsProxyUrl || '').trim();
  const smsGatewayReady = isValidSmsProxyUrl(smsProxyUrl) && opsSettings.smsEnabled !== false;
  const smsSenderId = (opsSettings.smsSenderId || 'TextLKDemo').trim() || 'TextLKDemo';

  const [section, setSection] = useState<'send' | 'track' | 'returns'>('send');
  const [testing, setTesting] = useState(false);
  const [preparingAll, setPreparingAll] = useState(false);
  const [connectionInfo, setConnectionInfo] = useState<{
    districtCount: number;
    activeWaybillCount: number;
  } | null>(null);
  const [lastError, setLastError] = useState('');
  const autoWarmedRef = useRef(false);

  // Shared Koombiyo reference caches
  const [districts, setDistricts] = useState<KoombiyoDistrict[]>([]);
  const [citiesByDistrict, setCitiesByDistrict] = useState<Record<string, KoombiyoCity[]>>({});
  const [loadingDistrictId, setLoadingDistrictId] = useState<string | null>(null);
  const [activeWaybills, setActiveWaybills] = useState<string[]>([]);
  const [loadingWaybills, setLoadingWaybills] = useState(false);

  // Send queue state
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('ready');
  const [searchQuery, setSearchQuery] = useState('');
  const [hideSent, setHideSent] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [rowOverrides, setRowOverrides] = useState<Record<string, KoombiyoRowOverride>>({});
  const [sentMap, setSentMap] = useState<Record<string, string>>(() => loadSentMap());
  const [smsSentMap, setSmsSentMap] = useState<Record<string, boolean>>(() =>
    loadBoolMap(SMS_SENT_STORAGE_KEY)
  );
  const [waSentMap, setWaSentMap] = useState<Record<string, boolean>>(() =>
    loadBoolMap(WA_SENT_STORAGE_KEY)
  );
  const [podFormat, setPodFormat] = useState<KoombiyoPodFormat>('A6');
  const [sendingOrderId, setSendingOrderId] = useState<string | null>(null);
  const [sendingBulk, setSendingBulk] = useState(false);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [sendingSmsId, setSendingSmsId] = useState<string | null>(null);
  const [sendingBulkSms, setSendingBulkSms] = useState(false);
  const [confirmSmsBulkOpen, setConfirmSmsBulkOpen] = useState(false);
  const [confirmCompleteBulkOpen, setConfirmCompleteBulkOpen] = useState(false);
  const [completingBulk, setCompletingBulk] = useState(false);
  const [confirmCompleteOrderId, setConfirmCompleteOrderId] = useState<string | null>(null);
  const [completingOrderId, setCompletingOrderId] = useState<string | null>(null);
  const [rateCache, setRateCache] = useState<Record<string, KoombiyoCustomerSuccessRate>>({});
  const [checkingRateId, setCheckingRateId] = useState<string | null>(null);

  // In-app Print Preview Modal state
  const [printModal, setPrintModal] = useState<{
    open: boolean;
    title: string;
    waybillIds: string[];
  }>({ open: false, title: '', waybillIds: [] });

  // Tracking state
  const [trackWaybill, setTrackWaybill] = useState('');
  const [trackingBusy, setTrackingBusy] = useState(false);
  const [trackDetails, setTrackDetails] = useState<Record<string, unknown> | null>(null);
  const [trackTimeline, setTrackTimeline] = useState<KoombiyoTimelineEvent[]>([]);

  // Returns state
  const [returnsList, setReturnsList] = useState<KoombiyoPendingReturn[]>([]);
  const [loadingReturns, setLoadingReturns] = useState(false);
  const [confirmReturnWb, setConfirmReturnWb] = useState<string | null>(null);
  const [markingReturnWb, setMarkingReturnWb] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(KOOMBIYO_SENT_KEY, JSON.stringify(sentMap));
    } catch {
      // Ignore storage quota errors
    }
  }, [sentMap]);

  useEffect(() => {
    try {
      localStorage.setItem(SMS_SENT_STORAGE_KEY, JSON.stringify(smsSentMap));
    } catch {
      // Ignore storage quota errors
    }
  }, [smsSentMap]);

  useEffect(() => {
    try {
      localStorage.setItem(WA_SENT_STORAGE_KEY, JSON.stringify(waSentMap));
    } catch {
      // Ignore storage quota errors
    }
  }, [waSentMap]);

  useEffect(() => {
    setSelectedIds(new Set());
    setConfirmBulkOpen(false);
    setConfirmSmsBulkOpen(false);
    setConfirmCompleteBulkOpen(false);
    setConfirmCompleteOrderId(null);
  }, [statusFilter]);

  // Silently warm Koombiyo districts + cities + active waybills for Ready orders once when tab opens
  useEffect(() => {
    if (!configured || autoWarmedRef.current) return;
    autoWarmedRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const [dists, pool] = await Promise.all([
          fetchKoombiyoDistricts(proxyUrl),
          fetchKoombiyoActiveWaybills(proxyUrl).catch(() => [] as string[]),
        ]);
        if (cancelled) return;
        if (dists.length > 0) setDistricts(dists);
        if (pool.length > 0) {
          setActiveWaybills(pool);
          setConnectionInfo({
            districtCount: dists.length,
            activeWaybillCount: pool.length,
          });
        }

        const readyOrders = orders.filter((o) => o.status === 'ready');

        if (pool.length > 0 && readyOrders.length > 0) {
          setRowOverrides((prev) => {
            const usedSet = new Set<string>([
              ...orders.map((o) => o.waybillId.trim()).filter(Boolean),
              ...Object.values(prev).map((v) => (v.waybillId || '').trim()).filter(Boolean),
              ...Object.values(sentMap).filter(Boolean),
            ]);
            const available = pool.filter((wb) => !usedSet.has(wb));
            if (available.length === 0) return prev;
            let changed = false;
            let idx = 0;
            const next = { ...prev };
            for (const order of readyOrders) {
              const curWb = (next[order.id]?.waybillId ?? order.waybillId ?? '').trim();
              if (!curWb && !sentMap[order.id] && idx < available.length) {
                next[order.id] = {
                  ...(next[order.id] || {}),
                  waybillId: available[idx],
                };
                idx += 1;
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }

        if (dists.length === 0) return;
        const distIds = Array.from(
          new Set(readyOrders.map((o) => matchDistrictId(o.district, dists)).filter(Boolean))
        ).slice(0, 6);
        for (const dId of distIds) {
          if (cancelled) return;
          const list = await fetchKoombiyoCities(proxyUrl, dId).catch(() => []);
          if (!cancelled && list.length > 0) {
            setCitiesByDistrict((prev) => ({ ...prev, [dId]: list }));
          }
        }
      } catch (error) {
        if (!cancelled) {
          setLastError(error instanceof Error ? error.message : 'Unable to sync Koombiyo districts.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [configured, proxyUrl, orders, sentMap]);

  const baseOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return [
        o.orderNumber,
        o.waybillId,
        o.receiverName,
        o.receiverPhone,
        o.district,
        o.city,
        o.description,
      ].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [orders, statusFilter, searchQuery]);

  const visibleOrders = useMemo(() => {
    if (!hideSent) return baseOrders;
    return baseOrders.filter((o) => !sentMap[o.id]);
  }, [baseOrders, hideSent, sentMap]);

  const selectedOrders = useMemo(
    () => visibleOrders.filter((o) => selectedIds.has(o.id)),
    [visibleOrders, selectedIds]
  );

  const actionTargetOrders = selectedOrders.length > 0 ? selectedOrders : visibleOrders;

  const isOrderInKoombiyo = (order: Order) =>
    Boolean(
      sentMap[order.id] ||
        (order.waybillId.trim() && (order.courier || '').toLowerCase().includes('koombiyo'))
    );

  const isSmsSentForOrder = (orderId: string) => Boolean(smsSentMap[`${orderId}:ready`]);
  const isWaSentForOrder = (orderId: string) => Boolean(waSentMap[`${orderId}:ready`]);

  const unsentTargetOrders = useMemo(
    () => actionTargetOrders.filter((o) => !isOrderInKoombiyo(o)),
    [actionTargetOrders, sentMap]
  );

  const completableTargetOrders = useMemo(
    () =>
      actionTargetOrders.filter(
        (o) =>
          o.status !== 'completed' &&
          o.status !== 'returned' &&
          o.status !== 'cancelled' &&
          (selectedOrders.length > 0 || isOrderInKoombiyo(o))
      ),
    [actionTargetOrders, selectedOrders.length, sentMap]
  );

  const printableWaybills = useMemo(
    () =>
      Array.from(
        new Set(
          actionTargetOrders
            .filter((o) => isOrderInKoombiyo(o))
            .map((o) => (sentMap[o.id] || rowOverrides[o.id]?.waybillId || o.waybillId || '').trim())
            .filter(Boolean)
        )
      ),
    [actionTargetOrders, sentMap, rowOverrides]
  );

  const allVisibleSelected =
    visibleOrders.length > 0 && visibleOrders.every((o) => selectedIds.has(o.id));

  function getRowValues(order: Order) {
    const ov = rowOverrides[order.id] || {};
    const waybillId = ov.waybillId ?? order.waybillId ?? '';
    const districtId = ov.districtId ?? matchDistrictId(order.district, districts);
    const cityList = districtId ? citiesByDistrict[districtId] || [] : [];
    const matchedCity =
      !ov.cityId && cityList.length > 0 ? matchCityOption(order.city, cityList) : null;
    const cityId = ov.cityId ?? matchedCity?.city_id ?? '';
    const cityName = ov.cityName ?? matchedCity?.city_name ?? order.city ?? '';
    const postalCode = ov.postalCode ?? matchedCity?.postal_code ?? order.postalCode ?? '';
    return { waybillId, districtId, cityId, cityName, postalCode, cityList };
  }

  function buildOrderMessage(order: Order, waybillOverride?: string): string {
    const wb = (waybillOverride || sentMap[order.id] || rowOverrides[order.id]?.waybillId || order.waybillId || '-').trim();
    const vars = {
      name: order.receiverName,
      order_number: order.orderNumber,
      description: order.description,
      qty: order.totalQty,
      cod: order.codAmount,
      waybill: wb || '-',
      courier: 'Koombiyo',
      shop: shopName,
    };
    const tpl =
      opsSettings.smsReadyTemplate ||
      DEFAULT_OPERATIONS_SETTINGS.smsReadyTemplate ||
      '{shop}: Order {order_number} ready via {courier}. WB: {waybill}. COD Rs {cod}. Thank you!';
    return fillWhatsAppTemplate(tpl, vars);
  }

  function buildOrderWhatsAppMessage(order: Order, waybillOverride?: string): string {
    const wb = (waybillOverride || sentMap[order.id] || rowOverrides[order.id]?.waybillId || order.waybillId || '-').trim();
    return fillWhatsAppTemplate(
      'Hi {name}, your order {order_number} ({description}) is packed & ready via {courier}. Tracking / Waybill: {waybill}. Total COD: Rs {cod}. - {shop}',
      {
        name: order.receiverName,
        order_number: order.orderNumber,
        description: order.description,
        qty: order.totalQty,
        cod: order.codAmount,
        waybill: wb || '-',
        courier: 'Koombiyo',
        shop: shopName,
      }
    );
  }

  function updateRowOverride(orderId: string, patch: KoombiyoRowOverride) {
    setRowOverrides((prev) => ({
      ...prev,
      [orderId]: { ...(prev[orderId] || {}), ...patch },
    }));
  }

  async function ensureDistrictsLoaded(): Promise<KoombiyoDistrict[]> {
    if (districts.length > 0) return districts;
    const list = await fetchKoombiyoDistricts(proxyUrl);
    setDistricts(list);
    return list;
  }

  async function loadCitiesForDistrict(districtId: string): Promise<KoombiyoCity[]> {
    if (!districtId) return [];
    if (citiesByDistrict[districtId]) return citiesByDistrict[districtId];
    setLoadingDistrictId(districtId);
    try {
      const list = await fetchKoombiyoCities(proxyUrl, districtId);
      setCitiesByDistrict((prev) => ({ ...prev, [districtId]: list }));
      return list;
    } finally {
      setLoadingDistrictId(null);
    }
  }

  async function handleTestConnection() {
    if (!configured) {
      onNotify('Enable Koombiyo API and enter your Worker URL in Settings first.', 'info');
      return;
    }
    setTesting(true);
    setLastError('');
    try {
      const res = await testKoombiyoConnection(proxyUrl);
      setConnectionInfo({
        districtCount: res.districtCount,
        activeWaybillCount: res.activeWaybillCount,
      });
      const dists = await fetchKoombiyoDistricts(proxyUrl).catch(() => []);
      if (dists.length > 0) setDistricts(dists);
      onNotify(
        `Koombiyo connected! ${res.districtCount} districts · ${res.activeWaybillCount} active waybills.`,
        'success'
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Koombiyo connection failed.';
      setLastError(msg);
      onNotify(msg, 'error');
    } finally {
      setTesting(false);
    }
  }

  // One-click Step 1: Match Districts/Cities + Fill unused Koombiyo Waybills
  async function handleAutoPrepareReady() {
    if (!configured) {
      onNotify('Enable Koombiyo API in Settings first.', 'info');
      return;
    }
    setPreparingAll(true);
    setLastError('');
    try {
      const [dists, pool] = await Promise.all([
        ensureDistrictsLoaded(),
        fetchKoombiyoActiveWaybills(proxyUrl),
      ]);
      setActiveWaybills(pool);
      setConnectionInfo({ districtCount: dists.length, activeWaybillCount: pool.length });

      const targets = selectedOrders.length > 0 ? selectedOrders : visibleOrders;
      const neededDistIds = Array.from(
        new Set(
          targets
            .map((o) => rowOverrides[o.id]?.districtId || matchDistrictId(o.district, dists))
            .filter(Boolean)
        )
      );
      for (const distId of neededDistIds) {
        await loadCitiesForDistrict(distId);
      }

      const usedSet = new Set<string>([
        ...orders.map((o) => o.waybillId.trim()).filter(Boolean),
        ...Object.values(rowOverrides).map((v) => (v.waybillId || '').trim()).filter(Boolean),
        ...Object.values(sentMap).filter(Boolean),
      ]);
      const available = pool.filter((wb) => !usedSet.has(wb));
      let filled = 0;
      const nextOverrides: Record<string, KoombiyoRowOverride> = { ...rowOverrides };
      for (const order of targets) {
        const curWb = (nextOverrides[order.id]?.waybillId ?? order.waybillId ?? '').trim();
        if (!curWb && filled < available.length) {
          nextOverrides[order.id] = {
            ...(nextOverrides[order.id] || {}),
            waybillId: available[filled],
          };
          filled += 1;
        }
      }
      setRowOverrides(nextOverrides);
      onNotify(
        `Ready! Matched ${neededDistIds.length} district(s)${
          filled > 0 ? ` and auto-filled ${filled} waybill(s)` : ''
        }.`,
        'success'
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Auto-prepare failed.';
      setLastError(msg);
      onNotify(msg, 'error');
    } finally {
      setPreparingAll(false);
    }
  }

  async function handleAutoFillWaybills() {
    if (!configured) {
      onNotify('Enable Koombiyo API in Settings first.', 'info');
      return;
    }
    const needingWb = actionTargetOrders.filter((o) => !getRowValues(o).waybillId.trim());
    if (needingWb.length === 0) {
      onNotify('All listed/selected orders already have waybill numbers.', 'info');
      return;
    }
    setLoadingWaybills(true);
    try {
      const pool = activeWaybills.length > 0 ? activeWaybills : await fetchKoombiyoActiveWaybills(proxyUrl);
      setActiveWaybills(pool);
      const usedSet = new Set<string>([
        ...orders.map((o) => o.waybillId.trim()).filter(Boolean),
        ...Object.values(rowOverrides).map((v) => (v.waybillId || '').trim()).filter(Boolean),
        ...Object.values(sentMap).filter(Boolean),
      ]);
      const available = pool.filter((wb) => !usedSet.has(wb));
      if (available.length === 0) {
        onNotify('No unused Koombiyo waybills available. Request more in Koombiyo portal.', 'error');
        return;
      }
      let assigned = 0;
      const nextOverrides: Record<string, KoombiyoRowOverride> = { ...rowOverrides };
      for (const order of needingWb) {
        if (assigned >= available.length) break;
        nextOverrides[order.id] = {
          ...(nextOverrides[order.id] || {}),
          waybillId: available[assigned],
        };
        assigned += 1;
      }
      setRowOverrides(nextOverrides);
      onNotify(`Auto-filled ${assigned} Koombiyo waybill number(s).`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to fetch active waybills.', 'error');
    } finally {
      setLoadingWaybills(false);
    }
  }

  function buildPayloadForOrder(order: Order): { payload: KoombiyoOrderPayload | null; error?: string } {
    const vals = getRowValues(order);
    if (!vals.waybillId.trim()) return { payload: null, error: 'Missing Waybill ID' };
    if (!vals.districtId) return { payload: null, error: 'Select Koombiyo District' };
    if (!vals.cityId || !vals.cityName) return { payload: null, error: 'Select Koombiyo City' };
    const cod = Math.round(order.codAmount || 0);
    if (cod < 100 || cod > 500000) {
      return { payload: null, error: 'COD must be LKR 100–500,000' };
    }
    return {
      payload: {
        waybill_id: vals.waybillId.trim(),
        order_number: order.orderNumber,
        customer_name: order.receiverName,
        customer_phone: order.receiverPhone,
        customer_address: order.deliveryAddress,
        customer_city_id: vals.cityId,
        customer_city_name: vals.cityName,
        customer_district_id: vals.districtId,
        customer_postal_code: vals.postalCode || '',
        description: order.description || 'Handbag Order',
        cod_amount: cod,
        product_value: Math.round(order.subtotal || cod),
        special_note: order.notes || '',
      },
    };
  }

  async function handleSendSingle(order: Order) {
    if (!configured) {
      onNotify('Enable Koombiyo API in Settings first.', 'info');
      return;
    }
    const built = buildPayloadForOrder(order);
    if (!built.payload) {
      onNotify(`${order.orderNumber}: ${built.error}`, 'error');
      return;
    }
    setSendingOrderId(order.id);
    try {
      await addKoombiyoOrder(proxyUrl, built.payload);
      // Save Koombiyo waybill + courier name directly into Firestore
      await batchSyncKoombiyoDispatch([{ order, waybillId: built.payload.waybill_id, courierName: 'Koombiyo' }]);
      setSentMap((prev) => ({ ...prev, [order.id]: built.payload!.waybill_id }));
      if (onOrdersSynced) await onOrdersSynced();
      onNotify(`Sent ${order.orderNumber} to Koombiyo (WB: ${built.payload.waybill_id})!`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to send order.', 'error');
    } finally {
      setSendingOrderId(null);
    }
  }

  async function handleSendBulk() {
    if (!configured || actionTargetOrders.length === 0) return;
    const payloads: Array<{ order: Order; payload: KoombiyoOrderPayload }> = [];
    const errors: string[] = [];

    for (const order of actionTargetOrders) {
      const built = buildPayloadForOrder(order);
      if (!built.payload) {
        errors.push(`${order.orderNumber}: ${built.error}`);
      } else {
        payloads.push({ order, payload: built.payload });
      }
    }

    if (errors.length > 0) {
      onNotify(
        `Fix before sending: ${errors[0]}${errors.length > 1 ? ` (+${errors.length - 1} more)` : ''}`,
        'error'
      );
      setConfirmBulkOpen(false);
      return;
    }

    setSendingBulk(true);
    try {
      const res = await addKoombiyoBulkOrders(
        proxyUrl,
        payloads.map((p) => p.payload)
      );
      await batchSyncKoombiyoDispatch(
        payloads.map((p) => ({
          order: p.order,
          waybillId: p.payload.waybill_id,
          courierName: 'Koombiyo',
        }))
      );
      const nextSent: Record<string, string> = { ...sentMap };
      payloads.forEach((p) => {
        nextSent[p.order.id] = p.payload.waybill_id;
      });
      setSentMap(nextSent);
      setSelectedIds(new Set());
      setConfirmBulkOpen(false);
      if (onOrdersSynced) await onOrdersSynced();
      onNotify(
        typeof res.message === 'string'
          ? res.message
          : `Sent ${payloads.length} order(s) to Koombiyo & synced waybills!`,
        'success'
      );
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Bulk send failed.', 'error');
    } finally {
      setSendingBulk(false);
    }
  }

  function markSmsSent(orderIds: string[]) {
    setSmsSentMap((prev) => {
      const next = { ...prev };
      orderIds.forEach((id) => {
        next[`${id}:ready`] = true;
      });
      return next;
    });
  }

  function markWaSent(orderId: string) {
    setWaSentMap((prev) => ({ ...prev, [`${orderId}:ready`]: true }));
  }

  async function handleSendRowSms(order: Order) {
    const msg = buildOrderMessage(order);
    if (!smsGatewayReady) {
      markSmsSent([order.id]);
      window.location.href = buildSmsUrl(order.receiverPhone, msg);
      onNotify('Opening phone SMS app (enable Text.lk in Settings for instant send).', 'info');
      return;
    }
    setSendingSmsId(order.id);
    try {
      const res = await sendSmsViaProxy({
        proxyUrl: smsProxyUrl,
        senderId: smsSenderId,
        messages: [{ orderId: order.id, recipient: order.receiverPhone, message: msg }],
      });
      if (res.sentCount > 0) {
        markSmsSent([order.id]);
        onNotify(`SMS sent to ${order.receiverName}.`, 'success');
      } else {
        onNotify(res.results[0]?.error || 'SMS failed.', 'error');
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'SMS send failed.', 'error');
    } finally {
      setSendingSmsId(null);
    }
  }

  async function handleSendBulkReadySms() {
    if (!smsGatewayReady) {
      onOpenSmsTab();
      return;
    }
    if (actionTargetOrders.length === 0) return;
    setSendingBulkSms(true);
    try {
      const res = await sendSmsViaProxy({
        proxyUrl: smsProxyUrl,
        senderId: smsSenderId,
        messages: actionTargetOrders.map((o) => ({
          orderId: o.id,
          recipient: o.receiverPhone,
          message: buildOrderMessage(o),
        })),
      });
      const succeededIds = res.results
        .filter((r) => r.ok && r.orderId)
        .map((r) => r.orderId as string);
      if (succeededIds.length > 0) {
        markSmsSent(succeededIds);
      }
      setConfirmSmsBulkOpen(false);
      onNotify(
        res.failedCount > 0
          ? `Sent ${res.sentCount} SMS, ${res.failedCount} failed.`
          : `Sent ${res.sentCount} Ready SMS update(s)! Now mark them Completed in Step 4.`,
        res.failedCount > 0 ? 'info' : 'success'
      );
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Bulk SMS failed.', 'error');
    } finally {
      setSendingBulkSms(false);
    }
  }

  async function handleMarkSingleCompleted(order: Order) {
    setCompletingOrderId(order.id);
    try {
      await transitionOrderStatus(order, 'completed');
      setConfirmCompleteOrderId(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
      if (onOrdersSynced) await onOrdersSynced();
      onNotify(`Marked ${order.orderNumber} as Completed!`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to mark order Completed.', 'error');
    } finally {
      setCompletingOrderId(null);
    }
  }

  async function handleMarkBulkCompleted() {
    if (completableTargetOrders.length === 0) {
      setConfirmCompleteBulkOpen(false);
      onNotify('Send orders to Koombiyo first (Step 2) or select orders to mark Completed.', 'info');
      return;
    }
    setCompletingBulk(true);
    try {
      await bulkTransitionOrders(completableTargetOrders, 'completed');
      const count = completableTargetOrders.length;
      setSelectedIds(new Set());
      setConfirmCompleteBulkOpen(false);
      if (onOrdersSynced) await onOrdersSynced();
      onNotify(`Marked ${count} order(s) as Completed!`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to complete orders.', 'error');
    } finally {
      setCompletingBulk(false);
    }
  }

  function openSinglePrintModal(order: Order) {
    const wb = (sentMap[order.id] || rowOverrides[order.id]?.waybillId || order.waybillId || '').trim();
    if (!wb) {
      onNotify('Assign a Koombiyo waybill ID and send the order first before printing.', 'info');
      return;
    }
    if (!isOrderInKoombiyo(order)) {
      onNotify(`Send ${order.orderNumber} to Koombiyo first ("Send" button), then click Print.`, 'info');
      return;
    }
    setPrintModal({
      open: true,
      title: `Label · ${order.orderNumber} (${wb})`,
      waybillIds: [wb],
    });
  }

  function openBulkPrintModal() {
    if (printableWaybills.length === 0) {
      onNotify('Send your orders to Koombiyo first (Step 2), then click Print.', 'info');
      return;
    }
    setPrintModal({
      open: true,
      title: `Batch Labels (${printableWaybills.length} orders)`,
      waybillIds: printableWaybills,
    });
  }

  async function handleCheckCustomerRate(order: Order) {
    if (!configured) {
      onNotify('Enable Koombiyo API in Settings first.', 'info');
      return;
    }
    setCheckingRateId(order.id);
    try {
      const rate = await fetchKoombiyoCustomerSuccessRate(proxyUrl, order.receiverPhone);
      setRateCache((prev) => ({ ...prev, [order.receiverPhone]: rate }));
      onNotify(
        `${order.receiverName}: ${rate.success_rate}% delivery rate (${rate.delivered_orders}/${rate.total_orders})`,
        rate.success_rate >= 70 ? 'success' : 'info'
      );
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'No delivery history found.', 'info');
    } finally {
      setCheckingRateId(null);
    }
  }

  async function handleTrackWaybill(wbOverride?: string) {
    const wb = (wbOverride ?? trackWaybill).trim();
    if (!wb) {
      onNotify('Enter or select a waybill ID to track.', 'error');
      return;
    }
    if (!configured) {
      onNotify('Enable Koombiyo API in Settings first.', 'info');
      return;
    }
    setTrackWaybill(wb);
    setTrackingBusy(true);
    setTrackDetails(null);
    setTrackTimeline([]);
    try {
      const [details, timeline] = await Promise.all([
        fetchKoombiyoOrderDetails(proxyUrl, wb).catch(() => null),
        fetchKoombiyoOrderTimeline(proxyUrl, wb).catch(() => []),
      ]);
      setTrackDetails(details);
      setTrackTimeline(timeline);
      if (!details && timeline.length === 0) {
        onNotify(`No tracking records found for ${wb}.`, 'info');
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Tracking lookup failed.', 'error');
    } finally {
      setTrackingBusy(false);
    }
  }

  async function handleLoadReturns() {
    if (!configured) {
      onNotify('Enable Koombiyo API in Settings first.', 'info');
      return;
    }
    setLoadingReturns(true);
    try {
      const list = await fetchKoombiyoPendingReturns(proxyUrl);
      setReturnsList(list);
      onNotify(`Loaded ${list.length} pending return(s).`, list.length > 0 ? 'info' : 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to load returns.', 'error');
    } finally {
      setLoadingReturns(false);
    }
  }

  async function handleMarkReturnReceived(waybillId: string) {
    setMarkingReturnWb(waybillId);
    try {
      await markKoombiyoReturnReceived(proxyUrl, waybillId);
      setReturnsList((prev) => prev.filter((r) => r.waybill_id !== waybillId));
      setConfirmReturnWb(null);
      onNotify(`Marked return ${waybillId} as received.`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to mark return received.', 'error');
    } finally {
      setMarkingReturnWb(null);
    }
  }

  function toggleRow(id: string) {
    setConfirmBulkOpen(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const ordersWithWaybills = useMemo(
    () => orders.filter((o) => o.waybillId || sentMap[o.id]).slice(0, 40),
    [orders, sentMap]
  );

  return (
    <div className="space-y-5">
      {/* Connection Status Banner */}
      <div
        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          configured
            ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
            : 'bg-amber-50 border-amber-200 text-amber-950'
        }`}
      >
        <div className="flex items-start gap-2.5 text-xs min-w-0">
          <ShieldCheck
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              configured ? 'text-emerald-700' : 'text-amber-700'
            }`}
          />
          <div className="min-w-0">
            <p className="font-semibold">
              {configured
                ? `Koombiyo API v2 Ready${
                    connectionInfo
                      ? ` · ${connectionInfo.activeWaybillCount} Active Waybills · ${connectionInfo.districtCount} Districts`
                      : ''
                  }`
                : 'Koombiyo API v2 Setup Needed'}
            </p>
            <p className="opacity-85 mt-0.5 leading-relaxed truncate">
              {configured
                ? `Send orders, print labels inside MS Glowing, and notify customers in one screen.`
                : 'Add KOOMBIYO_API_KEY & KOOMBIYO_PASSWORD in Cloudflare Secrets, then enable Koombiyo in Settings.'}
            </p>
            {lastError && (
              <p className="mt-1.5 text-[11px] font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 break-words">
                {lastError}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          {configured && (
            <button
              type="button"
              disabled={testing}
              onClick={handleTestConnection}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-emerald-300 text-emerald-900 rounded-lg hover:bg-emerald-100 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              <span>{testing ? 'Testing...' : 'Test'}</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-neutral-900 text-white rounded-lg hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-Section Switcher */}
      <div className="inline-flex items-center gap-1 p-1 bg-neutral-100 rounded-lg overflow-x-auto max-w-full">
        {(
          [
            ['send', 'Dispatch & Print', Send],
            ['track', 'Track & Timeline', Truck],
            ['returns', 'Pending Returns', RotateCcw],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSection(key)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
              section === key
                ? 'bg-white text-neutral-900 shadow-sm'
                : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* DISPATCH & PRINT SECTION */}
      {section === 'send' && (
        <div className="space-y-4">
          {/* Guided 4-Step All-in-One Action Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="bg-white border border-neutral-200 rounded-xl p-3.5 flex flex-col justify-between gap-2.5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  Step 1 · Prepare
                </p>
                <p className="text-xs text-neutral-600 mt-0.5">
                  Match Koombiyo districts, cities &amp; unused waybills.
                </p>
              </div>
              <button
                type="button"
                disabled={!configured || preparingAll}
                onClick={handleAutoPrepareReady}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-neutral-300 bg-neutral-50 text-neutral-900 rounded-lg hover:bg-neutral-100 disabled:opacity-45 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="truncate">{preparingAll ? 'Preparing...' : 'Auto-Match & Fill'}</span>
              </button>
            </div>

            <div className="bg-white border border-neutral-200 rounded-xl p-3.5 flex flex-col justify-between gap-2.5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  Step 2 · Dispatch ({actionTargetOrders.length})
                </p>
                <p className="text-xs text-neutral-600 mt-0.5">
                  {unsentTargetOrders.length === 0 && actionTargetOrders.length > 0
                    ? 'All listed orders are already in Koombiyo.'
                    : `Push ${unsentTargetOrders.length} unsent order(s) to Koombiyo.`}
                </p>
              </div>
              {confirmBulkOpen ? (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={sendingBulk}
                    onClick={handleSendBulk}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sendingBulk ? 'Sending...' : `Confirm (${actionTargetOrders.length})`}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sendingBulk}
                    onClick={() => setConfirmBulkOpen(false)}
                    className="px-2.5 py-2 text-xs font-medium border border-neutral-300 rounded-lg hover:bg-neutral-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!configured || actionTargetOrders.length === 0}
                  onClick={() => setConfirmBulkOpen(true)}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg disabled:opacity-45 cursor-pointer ${
                    unsentTargetOrders.length === 0 && actionTargetOrders.length > 0
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                      : 'bg-neutral-900 text-white hover:bg-neutral-800'
                  }`}
                >
                  {unsentTargetOrders.length === 0 && actionTargetOrders.length > 0 ? (
                    <>
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>All Sent (Resend)</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Send to Koombiyo ({unsentTargetOrders.length})</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="bg-white border border-neutral-200 rounded-xl p-3.5 flex flex-col justify-between gap-2.5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  Step 3 · Print &amp; Notify
                </p>
                <p className="text-xs text-neutral-600 mt-0.5">
                  Print labels here, then send SMS or WhatsApp.
                </p>
              </div>
              {confirmSmsBulkOpen ? (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={sendingBulkSms}
                    onClick={handleSendBulkReadySms}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 bg-sky-700 text-white text-xs font-semibold rounded-lg hover:bg-sky-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{sendingBulkSms ? 'Sending...' : `Send SMS (${actionTargetOrders.length})`}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sendingBulkSms}
                    onClick={() => setConfirmSmsBulkOpen(false)}
                    className="px-2.5 py-2 text-xs font-medium border border-neutral-300 rounded-lg hover:bg-neutral-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={!configured}
                    onClick={openBulkPrintModal}
                    className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-semibold rounded-lg disabled:opacity-45 cursor-pointer whitespace-nowrap ${
                      printableWaybills.length > 0
                        ? 'bg-sky-700 text-white hover:bg-sky-800'
                        : 'bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100'
                    }`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print ({printableWaybills.length})</span>
                  </button>
                  <button
                    type="button"
                    disabled={sendingBulkSms || actionTargetOrders.length === 0}
                    onClick={() =>
                      smsGatewayReady ? setConfirmSmsBulkOpen(true) : onOpenWhatsAppTab()
                    }
                    title={smsGatewayReady ? 'Send Bulk SMS to listed/selected orders' : 'Open WhatsApp tab'}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-medium border border-emerald-300 bg-emerald-50 text-emerald-900 rounded-lg hover:bg-emerald-100 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    {smsGatewayReady ? (
                      <>
                        <MessageSquare className="w-3.5 h-3.5 text-sky-700" />
                        <span>SMS ({actionTargetOrders.length})</span>
                      </>
                    ) : (
                      <>
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
                        <span>WhatsApp</span>
                      </>
                    )}
                  </button>
                  {smsGatewayReady && (
                    <button
                      type="button"
                      onClick={onOpenWhatsAppTab}
                      title="Open WhatsApp list"
                      aria-label="Open WhatsApp list"
                      className="inline-flex items-center justify-center px-2 py-2 text-xs font-medium border border-emerald-300 bg-white text-emerald-700 rounded-lg hover:bg-emerald-50 cursor-pointer shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="bg-white border border-neutral-200 rounded-xl p-3.5 flex flex-col justify-between gap-2.5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  Step 4 · Complete
                </p>
                <p className="text-xs text-neutral-600 mt-0.5">
                  Move finished orders to Completed after Koombiyo &amp; SMS.
                </p>
              </div>
              {confirmCompleteBulkOpen ? (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={completingBulk}
                    onClick={handleMarkBulkCompleted}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {completingBulk ? 'Saving...' : `Confirm (${completableTargetOrders.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={completingBulk}
                    onClick={() => setConfirmCompleteBulkOpen(false)}
                    className="px-2.5 py-2 text-xs font-medium border border-neutral-300 rounded-lg hover:bg-neutral-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={completingBulk || completableTargetOrders.length === 0}
                  onClick={() => setConfirmCompleteBulkOpen(true)}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg disabled:opacity-45 cursor-pointer whitespace-nowrap ${
                    completableTargetOrders.length > 0
                      ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                      : 'bg-neutral-100 text-neutral-500 border border-neutral-200'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Mark Completed ({completableTargetOrders.length})</span>
                </button>
              )}
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="bg-white border border-neutral-200 rounded-xl p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-1 flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search order #, waybill, name, phone, city..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-900"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
                className="px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
              >
                <option value="ready">Ready Orders</option>
                <option value="completed">Completed</option>
                <option value="pending">Pending</option>
                <option value="dispatched">Dispatched</option>
                <option value="all">All Statuses</option>
              </select>
              <select
                value={podFormat}
                onChange={(e) => setPodFormat(e.target.value as KoombiyoPodFormat)}
                aria-label="Label print format"
                className="px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
              >
                <option value="A6">A6 Label</option>
                <option value="THERMAL">Thermal</option>
                <option value="POD">Standard POD</option>
                <option value="DOT">Dot Matrix</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
              <label className="inline-flex items-center gap-1.5 text-neutral-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={() =>
                    allVisibleSelected
                      ? setSelectedIds(new Set())
                      : setSelectedIds(new Set(visibleOrders.map((o) => o.id)))
                  }
                  className="accent-neutral-900 cursor-pointer"
                />
                <span>All ({visibleOrders.length})</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-neutral-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideSent}
                  onChange={(e) => setHideSent(e.target.checked)}
                  className="accent-neutral-900 cursor-pointer"
                />
                <span>Hide sent</span>
              </label>
              <button
                type="button"
                disabled={!configured || loadingWaybills}
                onClick={handleAutoFillWaybills}
                className="inline-flex items-center gap-1 text-neutral-600 hover:text-neutral-900 cursor-pointer disabled:opacity-45"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{loadingWaybills ? 'Loading...' : 'Fill WB'}</span>
              </button>
            </div>
          </div>

          {/* Order Cards */}
          <div className="space-y-3">
            {visibleOrders.length === 0 ? (
              <div className="bg-white border border-neutral-200 rounded-xl px-6 py-12 text-center text-sm text-neutral-500">
                No orders match the current filter.
              </div>
            ) : (
              visibleOrders.map((order) => {
                const isSelected = selectedIds.has(order.id);
                const sentWb = sentMap[order.id];
                const vals = getRowValues(order);
                const displayWb = (sentWb || vals.waybillId || '').trim();
                const codOutOfRange = order.codAmount < 100 || order.codAmount > 500000;
                const rate = rateCache[order.receiverPhone];
                const isSending = sendingOrderId === order.id;

                return (
                  <div
                    key={order.id}
                    className={`border rounded-xl p-4 space-y-3 transition-colors ${
                      isSelected
                        ? 'bg-sky-50/40 border-sky-300'
                        : sentWb
                          ? 'bg-emerald-50/35 border-emerald-200'
                          : 'bg-white border-neutral-200'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleRow(order.id)}
                          aria-label={`Select order ${order.orderNumber}`}
                          className="w-4 h-4 mt-0.5 accent-neutral-900 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-neutral-900">
                              {order.orderNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                ORDER_STATUS_META[order.status].colorClass
                              }`}
                            >
                              {ORDER_STATUS_META[order.status].label}
                            </span>
                            <span className="text-xs font-semibold text-neutral-900 tabular-nums">
                              COD {formatRs(order.codAmount)}
                            </span>
                            {codOutOfRange && (
                              <span className="text-[11px] font-semibold text-rose-700">
                                COD must be Rs 100–500,000
                              </span>
                            )}
                            {isOrderInKoombiyo(order) && displayWb && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                <CheckCheck className="w-3.5 h-3.5" />
                                <span>In Koombiyo ({displayWb})</span>
                              </span>
                            )}
                            {isSmsSentForOrder(order.id) && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700">
                                <MessageSquare className="w-3 h-3" />
                                <span>SMS Sent</span>
                              </span>
                            )}
                            {isWaSentForOrder(order.id) && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                <MessageCircle className="w-3 h-3" />
                                <span>WA Sent</span>
                              </span>
                            )}
                            {rate && (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                  rate.success_rate >= 75
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : rate.success_rate >= 50
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                                }`}
                              >
                                <UserCheck className="w-3 h-3" />
                                <span>
                                  {rate.success_rate}% ({rate.delivered_orders}/{rate.total_orders})
                                </span>
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-medium text-neutral-900">
                            {order.receiverName}{' '}
                            <span className="font-mono text-xs text-neutral-500 font-normal">
                              · {order.receiverPhone}
                            </span>
                          </p>
                          <p className="text-xs text-neutral-600">
                            {order.deliveryAddress}
                            {order.city ? `, ${order.city}` : ''}
                            {order.district ? ` (${order.district})` : ''}
                          </p>
                        </div>
                      </div>

                      {/* Row Actions: Send + Print + Manual WhatsApp/SMS + Rate + Complete */}
                      <div className="flex flex-col gap-1.5 shrink-0 lg:min-w-[225px]">
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={!configured || isSending || codOutOfRange}
                            onClick={() => handleSendSingle(order)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-neutral-900 text-white text-xs font-medium rounded-lg hover:bg-neutral-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{isSending ? 'Sending...' : sentWb ? 'Resend' : 'Send'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={!configured}
                            onClick={() => openSinglePrintModal(order)}
                            title={
                              isOrderInKoombiyo(order)
                                ? 'Preview & print Koombiyo label'
                                : 'Send to Koombiyo first before printing'
                            }
                            className={`inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold border rounded-lg disabled:opacity-45 cursor-pointer whitespace-nowrap ${
                              isOrderInKoombiyo(order) && displayWb
                                ? 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                                : 'border-neutral-200 bg-neutral-50 text-neutral-500 hover:bg-neutral-100'
                            }`}
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <a
                            href={buildWhatsAppUrl(order.receiverPhone, buildOrderWhatsAppMessage(order))}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => markWaSent(order.id)}
                            className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium border rounded-lg whitespace-nowrap ${
                              isWaSentForOrder(order.id)
                                ? 'border-emerald-400 bg-emerald-100 text-emerald-900'
                                : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>WA</span>
                          </a>
                          <button
                            type="button"
                            disabled={sendingSmsId === order.id}
                            onClick={() => handleSendRowSms(order)}
                            className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium border rounded-lg disabled:opacity-45 cursor-pointer whitespace-nowrap ${
                              isSmsSentForOrder(order.id)
                                ? 'border-sky-400 bg-sky-100 text-sky-900'
                                : 'border-sky-200 bg-white text-sky-800 hover:bg-sky-50'
                            }`}
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>{sendingSmsId === order.id ? '...' : 'SMS'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={!configured || checkingRateId === order.id}
                            onClick={() => handleCheckCustomerRate(order)}
                            className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium border border-neutral-300 bg-white text-neutral-700 rounded-lg hover:bg-neutral-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          >
                            <UserCheck className="w-3 h-3" />
                            <span>{checkingRateId === order.id ? '...' : 'Rate'}</span>
                          </button>
                        </div>

                        {order.status !== 'completed' &&
                          order.status !== 'returned' &&
                          order.status !== 'cancelled' && (
                            confirmCompleteOrderId === order.id ? (
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={completingOrderId === order.id}
                                  onClick={() => handleMarkSingleCompleted(order)}
                                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>{completingOrderId === order.id ? 'Saving...' : 'Confirm Done'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCompleteOrderId(null)}
                                  className="px-2 py-1.5 text-[11px] font-medium border border-neutral-300 bg-white rounded-lg hover:bg-neutral-50 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmCompleteOrderId(order.id)}
                                className={`w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border rounded-lg cursor-pointer whitespace-nowrap ${
                                  isOrderInKoombiyo(order)
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                                    : 'border-neutral-200 bg-neutral-50 text-neutral-600 hover:bg-neutral-100'
                                }`}
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Mark Completed</span>
                              </button>
                            )
                          )}
                      </div>
                    </div>

                    {/* Waybill + District + City Mapping Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-neutral-100">
                      <div>
                        <label className="block text-[10px] font-medium text-neutral-500 mb-1">
                          Waybill ID
                        </label>
                        <input
                          type="text"
                          value={vals.waybillId}
                          onChange={(e) => updateRowOverride(order.id, { waybillId: e.target.value })}
                          placeholder="e.g. 102938475"
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-900"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-medium text-neutral-500 mb-1">
                          Koombiyo District
                        </label>
                        <select
                          value={vals.districtId}
                          onFocus={() => {
                            if (configured && districts.length === 0) {
                              ensureDistrictsLoaded().catch(() => undefined);
                            }
                          }}
                          onChange={async (e) => {
                            const nextDistId = e.target.value;
                            updateRowOverride(order.id, {
                              districtId: nextDistId,
                              cityId: '',
                              cityName: '',
                            });
                            if (nextDistId) {
                              const loaded = await loadCitiesForDistrict(nextDistId).catch(() => []);
                              const autoCity = matchCityOption(order.city, loaded);
                              if (autoCity) {
                                updateRowOverride(order.id, {
                                  districtId: nextDistId,
                                  cityId: autoCity.city_id,
                                  cityName: autoCity.city_name,
                                  postalCode: autoCity.postal_code || order.postalCode || '',
                                });
                              }
                            }
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                        >
                          <option value="">
                            {districts.length === 0 ? `${order.district || 'Select district'} (Syncing...)` : '-- Select District --'}
                          </option>
                          {districts.map((d) => (
                            <option key={d.district_id} value={d.district_id}>
                              {d.district_name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-medium text-neutral-500 mb-1">
                          Koombiyo City {loadingDistrictId === vals.districtId && vals.districtId ? '(loading...)' : ''}
                        </label>
                        <select
                          value={vals.cityId}
                          disabled={!vals.districtId}
                          onFocus={() => {
                            if (configured && vals.districtId && !citiesByDistrict[vals.districtId]) {
                              loadCitiesForDistrict(vals.districtId).catch(() => undefined);
                            }
                          }}
                          onChange={(e) => {
                            const selected = vals.cityList.find((c) => c.city_id === e.target.value);
                            updateRowOverride(order.id, {
                              cityId: e.target.value,
                              cityName: selected?.city_name || '',
                              postalCode: selected?.postal_code || order.postalCode || '',
                            });
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg disabled:bg-neutral-100"
                        >
                          <option value="">
                            {vals.districtId
                              ? vals.cityList.length === 0
                                ? 'Loading cities...'
                                : '-- Select City --'
                              : 'Select district first'}
                          </option>
                          {vals.cityList.map((c) => (
                            <option key={c.city_id} value={c.city_id}>
                              {c.city_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TRACK & TIMELINE SECTION */}
      {section === 'track' && (
        <div className="space-y-4">
          <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={trackWaybill}
                onChange={(e) => setTrackWaybill(e.target.value)}
                placeholder="Enter Koombiyo Waybill ID (e.g. 102938475)"
                className="flex-1 px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-900"
              />
              <button
                type="button"
                disabled={trackingBusy || !configured}
                onClick={() => handleTrackWaybill()}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2 bg-neutral-900 text-white text-xs font-medium rounded-lg hover:bg-neutral-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>{trackingBusy ? 'Checking...' : 'Track Parcel'}</span>
              </button>
              {trackWaybill.trim() && configured && (
                <button
                  type="button"
                  onClick={() =>
                    setPrintModal({
                      open: true,
                      title: `Label · ${trackWaybill.trim()}`,
                      waybillIds: [trackWaybill.trim()],
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 border border-sky-300 bg-sky-50 text-sky-900 text-xs font-semibold rounded-lg hover:bg-sky-100 cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Label</span>
                </button>
              )}
            </div>

            {ordersWithWaybills.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {ordersWithWaybills.slice(0, 12).map((o) => {
                  const wb = sentMap[o.id] || o.waybillId;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => handleTrackWaybill(wb)}
                      className="px-2.5 py-1 text-[11px] font-mono bg-neutral-50 border border-neutral-200 rounded-md hover:bg-neutral-100 cursor-pointer"
                    >
                      {o.orderNumber} · {wb}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {trackDetails && (
            <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-neutral-900">
                  Parcel Details ({trackWaybill})
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {Object.entries(trackDetails).flatMap(([sectionKey, sectionVal]) => {
                  if (sectionVal && typeof sectionVal === 'object' && !Array.isArray(sectionVal)) {
                    return Object.entries(sectionVal as Record<string, unknown>)
                      .filter(([, v]) => v !== null && v !== undefined && v !== '')
                      .slice(0, 12)
                      .map(([k, v]) => (
                        <div
                          key={`${sectionKey}.${k}`}
                          className="rounded-lg bg-neutral-50 border border-neutral-200/80 px-3 py-2"
                        >
                          <p className="text-[10px] uppercase tracking-wider text-neutral-500">
                            {k.replace(/_/g, ' ')}
                          </p>
                          <p className="text-xs font-medium text-neutral-900 mt-0.5 break-words">
                            {formatReadableValue(v)}
                          </p>
                        </div>
                      ));
                  }
                  if (sectionVal === null || sectionVal === undefined || sectionVal === '') return [];
                  return [
                    <div
                      key={sectionKey}
                      className="rounded-lg bg-neutral-50 border border-neutral-200/80 px-3 py-2"
                    >
                      <p className="text-[10px] uppercase tracking-wider text-neutral-500">
                        {sectionKey.replace(/_/g, ' ')}
                      </p>
                      <p className="text-xs font-medium text-neutral-900 mt-0.5 break-words">
                        {formatReadableValue(sectionVal)}
                      </p>
                    </div>,
                  ];
                })}
              </div>
            </div>
          )}

          {trackTimeline.length > 0 && (
            <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-neutral-900">Delivery Timeline</h3>
              <div className="divide-y divide-neutral-100">
                {trackTimeline.map((ev, idx) => (
                  <div key={idx} className="py-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-neutral-900">
                        {ev.status || ev.status_name || 'Update'}
                      </span>
                      <span className="text-neutral-500 font-mono">
                        {ev.status_date || ev.date || ev.created_at || ''}
                      </span>
                    </div>
                    {(ev.branch_name || ev.branch || ev.staff) && (
                      <p className="text-neutral-600">
                        {ev.branch_name || ev.branch || ''}
                        {ev.staff ? ` · ${ev.staff}` : ''}
                      </p>
                    )}
                    {(ev.remark || ev.reason) && (
                      <p className="text-neutral-500">{ev.remark || ev.reason}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* RETURNS SECTION */}
      {section === 'returns' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 bg-white border border-neutral-200 rounded-xl p-4">
            <div>
              <h3 className="text-sm font-semibold text-neutral-900">Pending Returns from Koombiyo</h3>
              <p className="text-xs text-neutral-500 mt-0.5">
                Fetch returned parcels waiting to be marked received back at your store.
              </p>
            </div>
            <button
              type="button"
              disabled={!configured || loadingReturns}
              onClick={handleLoadReturns}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-neutral-900 text-white text-xs font-medium rounded-lg hover:bg-neutral-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingReturns ? 'animate-spin' : ''}`} />
              <span>{loadingReturns ? 'Loading...' : 'Load Pending Returns'}</span>
            </button>
          </div>

          {returnsList.length === 0 ? (
            <div className="bg-white border border-neutral-200 rounded-xl px-6 py-12 text-center text-sm text-neutral-500">
              No pending returns loaded yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {returnsList.map((ret) => (
                <div
                  key={ret.waybill_id}
                  className="bg-white border border-neutral-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="text-xs space-y-0.5">
                    <p className="font-mono font-semibold text-neutral-900">
                      WB: {ret.waybill_id} {ret.order_number ? `· ${ret.order_number}` : ''}
                    </p>
                    <p className="text-neutral-700">
                      {ret.customer_name || '-'} {ret.customer_phone ? `· ${ret.customer_phone}` : ''}
                    </p>
                    {(ret.reason || ret.return_note_no) && (
                      <p className="text-neutral-500">
                        {ret.return_note_no ? `Note: ${ret.return_note_no}` : ''}
                        {ret.reason ? ` · ${ret.reason}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {confirmReturnWb === ret.waybill_id ? (
                      <>
                        <button
                          type="button"
                          disabled={markingReturnWb === ret.waybill_id}
                          onClick={() => handleMarkReturnReceived(ret.waybill_id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 cursor-pointer"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          <span>{markingReturnWb === ret.waybill_id ? 'Saving...' : 'Confirm Received'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmReturnWb(null)}
                          className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmReturnWb(ret.waybill_id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 border border-neutral-300 bg-white text-neutral-800 text-xs font-medium rounded-lg hover:bg-neutral-50 cursor-pointer whitespace-nowrap"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>Mark Received</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* In-App Direct Label Print Preview Modal */}
      <PodPrintModal
        open={printModal.open}
        title={printModal.title}
        proxyUrl={proxyUrl}
        waybillIds={printModal.waybillIds}
        initialFormat={podFormat}
        onClose={() => setPrintModal({ open: false, title: '', waybillIds: [] })}
        onNotify={onNotify}
      />
    </div>
  );
}
