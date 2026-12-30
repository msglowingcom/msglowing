import { OperationsSettings, Order, OrderStatus } from '../types';
import {
  fetchKoombiyoOrderDetails,
  fetchKoombiyoOrderTimeline,
  fetchKoombiyoPendingReturns,
  isKoombiyoConfigured,
  KoombiyoTimelineEvent,
  resolveKoombiyoProxyUrl,
} from './koombiyoService';
import {
  toggleOrderCodReceived,
  transitionOrderStatus,
} from './firestoreService';

const LAST_SYNC_STORAGE_KEY = 'ms_glowing_koombiyo_last_sync_ms';
export const KOOMBIYO_AUTO_SYNC_COOLDOWN_MS = 3 * 60 * 1000; // 3 min minimum between automatic runs
export const KOOMBIYO_AUTO_SYNC_INTERVAL_MS = 10 * 60 * 1000; // 10 min background interval
const MAX_ORDERS_PER_PASS = 25;
const CONCURRENCY = 3;

export interface KoombiyoAutoSyncSummary {
  checkedCount: number;
  updatedOrders: number;
  deliveredCount: number;
  returnedCount: number;
  dispatchedCount: number;
  codSettledCount: number;
  skippedByCooldown: boolean;
}

function getLastSyncMs(): number {
  try {
    const raw = window.localStorage.getItem(LAST_SYNC_STORAGE_KEY);
    return raw ? Number(raw) || 0 : 0;
  } catch {
    return 0;
  }
}

function setLastSyncMs(ts: number): void {
  try {
    window.localStorage.setItem(LAST_SYNC_STORAGE_KEY, String(ts));
  } catch {
    // ignore storage errors
  }
}

function flattenObject(
  input: unknown,
  out: Record<string, unknown> = {},
  depth = 0
): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || depth > 3) {
    return out;
  }
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const key = k.toLowerCase();
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenObject(v, out, depth + 1);
    } else if (!(key in out) && v !== null && v !== undefined && v !== '') {
      out[key] = v;
    }
  }
  return out;
}

function extractStatusText(
  details: Record<string, unknown> | null,
  timeline: KoombiyoTimelineEvent[]
): string {
  const candidates: string[] = [];

  if (details) {
    const flat = flattenObject(details);
    for (const key of [
      'current_status',
      'delivery_status',
      'order_status',
      'status_name',
      'last_status',
      'parcel_status',
      'status',
    ]) {
      const val = flat[key];
      if (typeof val === 'string' && val.trim() && !/^(ok|success|true|false|200)$/i.test(val.trim())) {
        candidates.push(val.trim());
      }
    }
  }

  if (timeline.length > 0) {
    // Koombiyo timelines may be newest-first or oldest-first — check both ends safely by picking any valid date or last/first
    const sorted = [...timeline].sort((a, b) => {
      const ta = Date.parse(a.status_date || a.date || a.created_at || '') || 0;
      const tb = Date.parse(b.status_date || b.date || b.created_at || '') || 0;
      return tb - ta;
    });
    const latest = sorted[0];
    if (latest) {
      const text = [latest.status, latest.status_name, latest.remark, latest.reason]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (text) candidates.push(text);
    }
  }

  return candidates.join(' | ');
}

function detectCodSettled(
  details: Record<string, unknown> | null,
  statusText: string
): boolean {
  if (details) {
    const flat = flattenObject(details);
    for (const key of [
      'cod_received',
      'is_cod_paid',
      'cod_paid',
      'is_paid',
      'payment_received',
    ]) {
      const val = flat[key];
      if (val === true || val === 1 || /^(1|true|yes|paid|received|settled|completed)$/i.test(String(val || '').trim())) {
        return true;
      }
    }
    for (const key of [
      'payment_status',
      'cod_status',
      'settlement_status',
      'paid_status',
    ]) {
      const val = String(flat[key] || '').trim();
      if (val && /^(paid|received|settled|completed|deposited|cod received|cod paid)$/i.test(val)) {
        return true;
      }
    }
  }
  if (/cod\s*(paid|received|settled|completed|deposited)|payment\s*(paid|received|settled|completed)/i.test(statusText)) {
    return true;
  }
  return false;
}

function mapKoombiyoTextToStatus(
  rawText: string,
  currentStatus: OrderStatus
): OrderStatus | null {
  const text = rawText.trim().toLowerCase();
  if (!text) return null;

  // Return takes high priority if explicitly returned/RTS
  if (/\b(return(ed|ing)?|rts|sent back|refused|rejected|return to sender|pending return)\b/.test(text)) {
    return currentStatus === 'returned' ? null : 'returned';
  }

  // Cancellation
  if (/\b(cancel(l)?ed)\b/.test(text)) {
    return currentStatus === 'cancelled' ? null : 'cancelled';
  }

  // Delivered / Completed (guard against negative phrases)
  const isNegativeDelivery =
    /\b(not delivered|undelivered|unsuccessful|incomplete|failed|attempt(ed)?|pending|reschedule(d)?|re-?attempt)\b/.test(
      text
    );
  if (!isNegativeDelivery && /\b(delivered|delivery complete(d)?|order complete(d)?|completed successfully)\b/.test(text)) {
    return currentStatus === 'completed' ? null : 'completed';
  }

  // In transit / dispatched / hub movement — only promote early states, never downgrade completed/returned
  if (
    (currentStatus === 'pending' || currentStatus === 'ready') &&
    /\b(dispatch(ed)?|picked|pickup|in transit|out for delivery|received at|hub|branch|manifest|rider|on hold|reschedule(d)?|attempt(ed)?)\b/.test(
      text
    )
  ) {
    return 'dispatched';
  }

  return null;
}

function isKoombiyoOrderCandidate(order: Order): boolean {
  if (!order.waybillId || !order.waybillId.trim()) return false;
  const courier = (order.courier || '').trim().toLowerCase();
  if (courier && !courier.includes('koombiyo')) return false;
  if (order.status === 'cancelled' || order.status === 'returned') return false;
  if (order.status === 'completed' && order.codReceived) return false;
  return true;
}

export async function runKoombiyoAutoSync(
  orders: Order[],
  opsSettings: OperationsSettings,
  options: { force?: boolean } = {}
): Promise<KoombiyoAutoSyncSummary> {
  const empty: KoombiyoAutoSyncSummary = {
    checkedCount: 0,
    updatedOrders: 0,
    deliveredCount: 0,
    returnedCount: 0,
    dispatchedCount: 0,
    codSettledCount: 0,
    skippedByCooldown: false,
  };

  if (!isKoombiyoConfigured(opsSettings)) return empty;
  const proxyUrl = resolveKoombiyoProxyUrl(opsSettings);
  if (!proxyUrl) return empty;

  const now = Date.now();
  if (!options.force && now - getLastSyncMs() < KOOMBIYO_AUTO_SYNC_COOLDOWN_MS) {
    return { ...empty, skippedByCooldown: true };
  }

  const candidates = orders
    .filter(isKoombiyoOrderCandidate)
    // Prioritize active in-flight parcels first, then completed orders waiting for COD settlement
    .sort((a, b) => {
      const rank = (s: OrderStatus) =>
        s === 'dispatched' ? 0 : s === 'ready' ? 1 : s === 'pending' ? 2 : 3;
      return rank(a.status) - rank(b.status);
    })
    .slice(0, MAX_ORDERS_PER_PASS);

  if (candidates.length === 0) {
    setLastSyncMs(now);
    return empty;
  }

  // Record attempt timestamp right away so parallel tabs/reloads stay polite
  setLastSyncMs(now);

  // 1) Fetch pending returns list once per pass
  const pendingReturnSet = new Set<string>();
  try {
    const returns = await fetchKoombiyoPendingReturns(proxyUrl);
    for (const r of returns) {
      const wb = String(r.waybill_id || '').trim().toUpperCase();
      if (wb) pendingReturnSet.add(wb);
    }
  } catch {
    // Continue with individual order lookups even if pending-returns endpoint fails
  }

  const summary: KoombiyoAutoSyncSummary = {
    ...empty,
    checkedCount: candidates.length,
  };

  async function processOne(order: Order): Promise<void> {
    const wb = order.waybillId.trim();
    const wbUpper = wb.toUpperCase();

    // Fast path: matched inside Koombiyo pending returns list
    if (pendingReturnSet.has(wbUpper)) {
      if (order.status !== 'returned') {
        await transitionOrderStatus(order, 'returned');
        summary.updatedOrders += 1;
        summary.returnedCount += 1;
      }
      return;
    }

    let details: Record<string, unknown> | null = null;
    try {
      details = await fetchKoombiyoOrderDetails(proxyUrl, wb);
    } catch {
      details = null;
    }

    let statusText = extractStatusText(details, []);
    let timeline: KoombiyoTimelineEvent[] = [];

    // Fetch timeline only if details didn't give a clear status or we still need COD clues
    if (!mapKoombiyoTextToStatus(statusText, order.status)) {
      try {
        timeline = await fetchKoombiyoOrderTimeline(proxyUrl, wb);
        statusText = extractStatusText(details, timeline);
      } catch {
        // Ignore individual lookup failure
      }
    }

    const mappedStatus = mapKoombiyoTextToStatus(statusText, order.status);
    const codSettled = detectCodSettled(details, statusText);

    let changed = false;
    let effectiveOrder: Order = order;

    if (mappedStatus && mappedStatus !== order.status) {
      await transitionOrderStatus(order, mappedStatus);
      effectiveOrder = { ...order, status: mappedStatus };
      changed = true;
      if (mappedStatus === 'completed') summary.deliveredCount += 1;
      if (mappedStatus === 'returned') summary.returnedCount += 1;
      if (mappedStatus === 'dispatched') summary.dispatchedCount += 1;
    }

    if (codSettled && !order.codReceived && effectiveOrder.status === 'completed') {
      await toggleOrderCodReceived(effectiveOrder, true);
      summary.codSettledCount += 1;
      changed = true;
    }

    if (changed) {
      summary.updatedOrders += 1;
    }
  }

  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    const slice = candidates.slice(i, i + CONCURRENCY);
    await Promise.allSettled(slice.map((order) => processOne(order)));
  }

  return summary;
}
