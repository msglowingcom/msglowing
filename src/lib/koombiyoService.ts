import { auth } from './firebase';
import { isValidSmsProxyUrl } from './smsService';
import { OperationsSettings } from '../types';
import { parseWaybillCode } from '../utils/formatters';

export interface KoombiyoDistrict {
  district_id: string;
  district_name: string;
}

export interface KoombiyoCity {
  city_id: string;
  city_name: string;
  postal_code?: string;
}

export interface KoombiyoOrderPayload {
  waybill_id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  customer_city_id: string;
  customer_city_name: string;
  customer_district_id: string;
  customer_postal_code: string;
  description: string;
  cod_amount: number;
  product_value: number;
  special_note: string;
}

export interface KoombiyoCustomerSuccessRate {
  total_orders: number;
  delivered_orders: number;
  returned_orders: number;
  success_rate: number;
}

export interface KoombiyoTimelineEvent {
  status?: string;
  status_name?: string;
  date?: string;
  status_date?: string;
  created_at?: string;
  branch?: string;
  branch_name?: string;
  staff?: string;
  remark?: string;
  reason?: string;
}

export interface KoombiyoPendingReturn {
  waybill_id: string;
  order_number?: string;
  customer_name?: string;
  customer_phone?: string;
  return_note_no?: string;
  status?: string;
  reason?: string;
  date?: string;
}

export type KoombiyoPodFormat = 'A6' | 'THERMAL' | 'POD' | 'DOT';

export function resolveKoombiyoProxyUrl(opsSettings: OperationsSettings): string {
  return (opsSettings.koombiyoProxyUrl || opsSettings.smsProxyUrl || '').trim();
}

export function isKoombiyoConfigured(opsSettings: OperationsSettings): boolean {
  const url = resolveKoombiyoProxyUrl(opsSettings);
  return opsSettings.koombiyoEnabled === true && isValidSmsProxyUrl(url);
}

function normalizeProxyBase(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

function unwrapArray<T>(data: unknown, keys: string[]): T[] {
  if (Array.isArray(data)) return data as T[];
  if (!data || typeof data !== 'object') return [];
  const obj = data as Record<string, unknown>;
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key] as T[];
  }
  if (obj.data && typeof obj.data === 'object') {
    const nested = obj.data as Record<string, unknown>;
    for (const key of keys) {
      if (Array.isArray(nested[key])) return nested[key] as T[];
    }
    if (Array.isArray(obj.data)) return obj.data as T[];
  }
  return [];
}

async function callKoombiyoJson<T = Record<string, unknown>>(
  proxyUrl: string,
  routePath: string,
  body: Record<string, unknown> = {}
): Promise<T> {
  const cleanBase = normalizeProxyBase(proxyUrl);
  if (!isValidSmsProxyUrl(cleanBase)) {
    throw new Error('Configure your HTTPS Cloudflare Worker URL in Settings first.');
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in again before using Koombiyo API.');
  }
  const idToken = await user.getIdToken();
  let res: Response;
  try {
    res = await fetch(`${cleanBase}${routePath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    throw new Error(
      `Cannot connect to Worker (${cleanBase}). Make sure: (1) latest worker.js is deployed, (2) ALLOWED_ORIGINS includes ${currentOrigin}, (3) Proxy URL in Settings is exact.`
    );
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      typeof data.error === 'string'
        ? data.error
        : typeof data.message === 'string'
          ? data.message
          : `Koombiyo request failed (HTTP ${res.status}).`;
    throw new Error(msg);
  }
  return data as T;
}

async function fetchKoombiyoPdfBlob(
  proxyUrl: string,
  routePath: string,
  body: Record<string, unknown>,
  fallbackFilename: string
): Promise<{ blob: Blob; filename: string }> {
  const cleanBase = normalizeProxyBase(proxyUrl);
  if (!isValidSmsProxyUrl(cleanBase)) {
    throw new Error('Configure your HTTPS Cloudflare Worker URL in Settings first.');
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in again before loading POD PDFs.');
  }
  const idToken = await user.getIdToken();
  let res: Response;
  try {
    res = await fetch(`${cleanBase}${routePath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    throw new Error(
      `Cannot connect to Worker (${cleanBase}). Make sure ALLOWED_ORIGINS includes ${currentOrigin} and latest worker.js is deployed.`
    );
  }

  const ct = res.headers.get('content-type') || '';
  if (!res.ok || ct.includes('application/json')) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new Error(
      (typeof data.error === 'string' && data.error) ||
        (typeof data.message === 'string' && data.message) ||
        `Failed to generate POD PDF (HTTP ${res.status}).`
    );
  }

  const blob = await res.blob();
  return { blob, filename: fallbackFilename };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function testKoombiyoConnection(proxyUrl: string): Promise<{
  ok: boolean;
  districtCount: number;
  activeWaybillCount: number;
}> {
  return callKoombiyoJson(proxyUrl, '/koombiyo/test', {});
}

export async function fetchKoombiyoDistricts(proxyUrl: string): Promise<KoombiyoDistrict[]> {
  const data = await callKoombiyoJson<Record<string, unknown>>(proxyUrl, '/koombiyo/districts', {});
  return unwrapArray<Record<string, unknown>>(data, ['districts']).map((d) => ({
    district_id: String(d.district_id ?? d.id ?? ''),
    district_name: String(d.district_name ?? d.name ?? ''),
  })).filter((d) => d.district_id && d.district_name);
}

export async function fetchKoombiyoCities(
  proxyUrl: string,
  districtId: string,
  cityName = ''
): Promise<KoombiyoCity[]> {
  const data = await callKoombiyoJson<Record<string, unknown>>(proxyUrl, '/koombiyo/cities', {
    district_id: districtId,
    ...(cityName.trim() ? { city_name: cityName.trim() } : {}),
  });
  return unwrapArray<Record<string, unknown>>(data, ['cities']).map((c) => ({
    city_id: String(c.city_id ?? c.id ?? ''),
    city_name: String(c.city_name ?? c.name ?? ''),
    postal_code: c.postal_code ? String(c.postal_code) : undefined,
  })).filter((c) => c.city_id && c.city_name);
}

export interface KoombiyoDeliveryRate {
  branch_name: string;
  city_name: string;
  district_name: string;
  initial_charge: number;
  charge_per_kg: number;
}

export async function fetchKoombiyoDeliveryRates(
  proxyUrl: string,
  options: { search?: string; cityId?: string; limit?: number; offset?: number } = {}
): Promise<{ rates: KoombiyoDeliveryRate[]; totalCount: number }> {
  const data = await callKoombiyoJson<Record<string, unknown>>(
    proxyUrl,
    '/koombiyo/delivery-rates',
    {
      ...(options.cityId ? { city_id: options.cityId } : {}),
      ...(options.search?.trim() ? { search: options.search.trim() } : {}),
      limit: String(options.limit ?? 50),
      offset: String(options.offset ?? 0),
    }
  );
  const raw = unwrapArray<Record<string, unknown>>(data, ['delivery_rates', 'rates']);
  const rates: KoombiyoDeliveryRate[] = raw.map((r) => ({
    branch_name: String(r.branch_name ?? ''),
    city_name: String(r.city_name ?? ''),
    district_name: String(r.district_name ?? ''),
    initial_charge: Number(r.initial_charge ?? 0) || 0,
    charge_per_kg: Number(r.charge_per_kg ?? 0) || 0,
  }));
  const root =
    data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
  const totalCount = Number(root.total_count ?? root.filtered_count ?? rates.length) || rates.length;
  return { rates, totalCount };
}

export async function fetchKoombiyoActiveWaybills(proxyUrl: string): Promise<string[]> {
  const data = await callKoombiyoJson<Record<string, unknown>>(
    proxyUrl,
    '/koombiyo/active-waybills',
    {}
  );
  const raw = unwrapArray<unknown>(data, ['waybills']);
  return raw
    .map((item) => {
      if (typeof item === 'string' || typeof item === 'number') return String(item).trim();
      if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>;
        return String(o.waybill_id ?? o.waybill ?? o.id ?? '').trim();
      }
      return '';
    })
    .filter(Boolean);
}

export async function addKoombiyoOrder(
  proxyUrl: string,
  order: KoombiyoOrderPayload
): Promise<Record<string, unknown>> {
  return callKoombiyoJson(proxyUrl, '/koombiyo/add-order', { ...order });
}

export async function addKoombiyoBulkOrders(
  proxyUrl: string,
  orders: KoombiyoOrderPayload[]
): Promise<Record<string, unknown>> {
  return callKoombiyoJson(proxyUrl, '/koombiyo/add-bulk-orders', { orders });
}

export async function fetchKoombiyoOrderDetails(
  proxyUrl: string,
  waybillId: string
): Promise<Record<string, unknown>> {
  return callKoombiyoJson(proxyUrl, '/koombiyo/order-details', { waybill_id: waybillId });
}

export async function fetchKoombiyoOrderTimeline(
  proxyUrl: string,
  waybillId: string
): Promise<KoombiyoTimelineEvent[]> {
  const data = await callKoombiyoJson<Record<string, unknown>>(
    proxyUrl,
    '/koombiyo/order-timeline',
    { waybill_id: waybillId }
  );
  return unwrapArray<KoombiyoTimelineEvent>(data, ['timeline', 'events']);
}

export async function fetchKoombiyoCustomerSuccessRate(
  proxyUrl: string,
  phone: string
): Promise<KoombiyoCustomerSuccessRate> {
  const data = await callKoombiyoJson<Record<string, unknown>>(
    proxyUrl,
    '/koombiyo/customer-success-rate',
    { customer_phone: phone }
  );
  const root =
    data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
  const total = Number(root.total_orders ?? 0) || 0;
  const delivered = Number(root.delivered_orders ?? 0) || 0;
  const returned = Number(root.returned_orders ?? 0) || 0;
  const rawRate = root.success_rate;
  const parsedRate =
    typeof rawRate === 'number'
      ? rawRate
      : typeof rawRate === 'string'
        ? parseFloat(rawRate.replace('%', ''))
        : total > 0
          ? (delivered / total) * 100
          : 0;
  return {
    total_orders: total,
    delivered_orders: delivered,
    returned_orders: returned,
    success_rate: Number.isFinite(parsedRate) ? Math.round(parsedRate) : 0,
  };
}

export async function fetchKoombiyoSinglePodBlob(
  proxyUrl: string,
  waybillId: string,
  format: KoombiyoPodFormat = 'A6'
): Promise<{ blob: Blob; filename: string }> {
  return fetchKoombiyoPdfBlob(
    proxyUrl,
    '/koombiyo/single-pod',
    { waybill_id: waybillId, format },
    `koombiyo-${waybillId}-${format}.pdf`
  );
}

export async function fetchKoombiyoBulkPodsBlob(
  proxyUrl: string,
  waybillIds: string[],
  format: KoombiyoPodFormat = 'A6'
): Promise<{ blob: Blob; filename: string }> {
  return fetchKoombiyoPdfBlob(
    proxyUrl,
    '/koombiyo/bulk-pods',
    { waybill_ids: waybillIds, format },
    `koombiyo-pods-${waybillIds.length}-${format}.pdf`
  );
}

export async function downloadKoombiyoSinglePod(
  proxyUrl: string,
  waybillId: string,
  format: KoombiyoPodFormat = 'A6'
): Promise<void> {
  const { blob, filename } = await fetchKoombiyoSinglePodBlob(proxyUrl, waybillId, format);
  triggerBlobDownload(blob, filename);
}

export async function downloadKoombiyoBulkPods(
  proxyUrl: string,
  waybillIds: string[],
  format: KoombiyoPodFormat = 'A6'
): Promise<void> {
  const { blob, filename } = await fetchKoombiyoBulkPodsBlob(proxyUrl, waybillIds, format);
  triggerBlobDownload(blob, filename);
}

export async function fetchKoombiyoPendingReturns(
  proxyUrl: string
): Promise<KoombiyoPendingReturn[]> {
  const data = await callKoombiyoJson<Record<string, unknown>>(
    proxyUrl,
    '/koombiyo/pending-returns',
    { limit: '50', offset: '0' }
  );
  return unwrapArray<KoombiyoPendingReturn>(data, ['pending_returns', 'returns', 'return_orders']);
}

export async function markKoombiyoReturnReceived(
  proxyUrl: string,
  waybillId: string
): Promise<Record<string, unknown>> {
  return callKoombiyoJson(proxyUrl, '/koombiyo/mark-return-received', { waybill_id: waybillId });
}

export function matchDistrictId(
  orderDistrict: string,
  districts: KoombiyoDistrict[]
): string {
  const target = (orderDistrict || '').trim().toLowerCase();
  if (!target || districts.length === 0) return '';
  const exact = districts.find((d) => d.district_name.trim().toLowerCase() === target);
  if (exact) return exact.district_id;
  const partial = districts.find(
    (d) =>
      d.district_name.trim().toLowerCase().includes(target) ||
      target.includes(d.district_name.trim().toLowerCase())
  );
  return partial?.district_id || '';
}

export function matchCityOption(
  orderCity: string,
  cities: KoombiyoCity[]
): KoombiyoCity | null {
  const target = (orderCity || '').trim().toLowerCase();
  if (!target || cities.length === 0) return null;
  const exact = cities.find((c) => c.city_name.trim().toLowerCase() === target);
  if (exact) return exact;
  const starts = cities.find((c) => c.city_name.trim().toLowerCase().startsWith(target));
  if (starts) return starts;
  return (
    cities.find(
      (c) =>
        c.city_name.trim().toLowerCase().includes(target) ||
        target.includes(c.city_name.trim().toLowerCase())
    ) || null
  );
}

export interface GroupedWaybillRange {
  startCode: string;
  endCode: string;
  count: number;
}

export function groupWaybillsIntoRanges(waybills: string[]): GroupedWaybillRange[] {
  const byPrefix = new Map<string, { prefix: string; pad: number; nums: Set<number> }>();

  for (const raw of waybills) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const parsed = parseWaybillCode(clean);
    if (!parsed || !Number.isFinite(parsed.num)) continue;
    const key = parsed.prefix.toLowerCase();
    const existing = byPrefix.get(key);
    if (existing) {
      existing.nums.add(parsed.num);
      if (parsed.pad > existing.pad) existing.pad = parsed.pad;
    } else {
      byPrefix.set(key, {
        prefix: parsed.prefix,
        pad: parsed.pad,
        nums: new Set([parsed.num]),
      });
    }
  }

  const ranges: GroupedWaybillRange[] = [];
  byPrefix.forEach(({ prefix, pad, nums }) => {
    const sorted = Array.from(nums).sort((a, b) => a - b);
    if (sorted.length === 0) return;
    let start = sorted[0];
    let prev = sorted[0];

    for (let i = 1; i < sorted.length; i++) {
      const curr = sorted[i];
      if (curr === prev + 1) {
        prev = curr;
      } else {
        ranges.push({
          startCode: `${prefix}${String(start).padStart(pad, '0')}`,
          endCode: `${prefix}${String(prev).padStart(pad, '0')}`,
          count: prev - start + 1,
        });
        start = curr;
        prev = curr;
      }
    }

    ranges.push({
      startCode: `${prefix}${String(start).padStart(pad, '0')}`,
      endCode: `${prefix}${String(prev).padStart(pad, '0')}`,
      count: prev - start + 1,
    });
  });

  return ranges.sort((a, b) => b.count - a.count);
}

export function isWaybillRangeCovered(
  existingRanges: Array<{ startCode: string; endCode: string }>,
  candidate: { startCode: string; endCode: string }
): boolean {
  const cStart = parseWaybillCode(candidate.startCode);
  const cEnd = parseWaybillCode(candidate.endCode);
  if (!cStart || !cEnd || cStart.prefix.toLowerCase() !== cEnd.prefix.toLowerCase()) {
    return false;
  }
  const cMin = Math.min(cStart.num, cEnd.num);
  const cMax = Math.max(cStart.num, cEnd.num);
  const cPrefix = cStart.prefix.toLowerCase();

  return existingRanges.some((r) => {
    const rStart = parseWaybillCode(r.startCode);
    const rEnd = parseWaybillCode(r.endCode);
    if (!rStart || !rEnd || rStart.prefix.toLowerCase() !== rEnd.prefix.toLowerCase()) {
      return false;
    }
    if (rStart.prefix.toLowerCase() !== cPrefix) return false;
    const rMin = Math.min(rStart.num, rEnd.num);
    const rMax = Math.max(rStart.num, rEnd.num);
    return rMin <= cMin && rMax >= cMax;
  });
}
