export interface OrderLinkItem {
  /** Product ID when referencing live catalog; empty string for custom item */
  productId: string;
  name: string;
  color?: string;
  qty: number;
  unitPrice: number;
}

export interface ParsedOrderLinkPayload {
  items: OrderLinkItem[];
  deliveryFee?: number;
  note?: string;
  customerName?: string;
  customerPhone?: string;
}

const DEFAULT_PUBLIC_ORIGIN = 'https://msglowing.com';

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function getOrderBaseOrigin(): string {
  if (typeof window === 'undefined') return DEFAULT_PUBLIC_ORIGIN;
  const { origin, hostname } = window.location;
  // Keep links working nicely on localhost, preview URLs, and msglowing.com
  if (!origin || origin === 'null' || hostname === '') {
    return DEFAULT_PUBLIC_ORIGIN;
  }
  return origin;
}

export function buildCustomerOrderLink(
  payload: ParsedOrderLinkPayload,
  originOverride?: string
): string {
  const origin = (originOverride || getOrderBaseOrigin()).replace(/\/+$/, '');
  const cleanItems = payload.items
    .filter((i) => i.name.trim() && i.qty > 0)
    .slice(0, 15)
    .map((i) => ({
      p: (i.productId || '').trim().slice(0, 128),
      n: i.name.trim().slice(0, 100),
      ...(i.color?.trim() ? { c: i.color.trim().slice(0, 40) } : {}),
      q: Math.max(1, Math.min(99, Math.floor(Number(i.qty) || 1))),
      r: Math.max(0, Math.round(Number(i.unitPrice) || 0)),
    }));

  const hasDetails =
    cleanItems.length > 0 ||
    typeof payload.deliveryFee === 'number' ||
    Boolean(payload.note?.trim()) ||
    Boolean(payload.customerName?.trim()) ||
    Boolean(payload.customerPhone?.trim());

  if (!hasDetails) {
    return `${origin}/#order`;
  }

  const compact: Record<string, unknown> = {};
  if (cleanItems.length > 0) compact.i = cleanItems;
  if (typeof payload.deliveryFee === 'number' && Number.isFinite(payload.deliveryFee)) {
    compact.f = Math.max(0, Math.round(payload.deliveryFee));
  }
  if (payload.note?.trim()) compact.m = payload.note.trim().slice(0, 200);
  if (payload.customerName?.trim()) compact.cn = payload.customerName.trim().slice(0, 80);
  if (payload.customerPhone?.trim()) compact.cp = payload.customerPhone.trim().slice(0, 20);

  const encoded = toBase64Url(JSON.stringify(compact));
  return `${origin}/#order?d=${encoded}`;
}

export function parseOrderLinkFromLocation(): ParsedOrderLinkPayload {
  if (typeof window === 'undefined') return { items: [] };

  const hash = window.location.hash || '';
  const hashQueryIdx = hash.indexOf('?');
  const rawQuery =
    hashQueryIdx >= 0 ? hash.slice(hashQueryIdx + 1) : window.location.search.replace(/^\?/, '');

  const params = new URLSearchParams(rawQuery);
  const encoded = params.get('d');
  if (!encoded) return { items: [] };

  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as {
      i?: Array<{ p?: string; n?: string; c?: string; q?: number; r?: number }>;
      f?: number;
      m?: string;
      cn?: string;
      cp?: string;
    };

    const items: OrderLinkItem[] = Array.isArray(parsed.i)
      ? parsed.i
          .filter((item) => item && String(item.n || '').trim())
          .slice(0, 15)
          .map((item) => ({
            productId: String(item.p || '').trim().slice(0, 128),
            name: String(item.n || '').trim().slice(0, 100),
            color: item.c ? String(item.c).trim().slice(0, 40) : undefined,
            qty: Math.max(1, Math.min(99, Math.floor(Number(item.q) || 1))),
            unitPrice: Math.max(0, Math.round(Number(item.r) || 0)),
          }))
      : [];

    return {
      items,
      deliveryFee:
        typeof parsed.f === 'number' && Number.isFinite(parsed.f)
          ? Math.max(0, Math.round(parsed.f))
          : undefined,
      note: typeof parsed.m === 'string' ? parsed.m.trim().slice(0, 200) : undefined,
      customerName: typeof parsed.cn === 'string' ? parsed.cn.trim().slice(0, 80) : undefined,
      customerPhone: typeof parsed.cp === 'string' ? parsed.cp.trim().slice(0, 20) : undefined,
    };
  } catch {
    return { items: [] };
  }
}

export function isOrderHashOrQuery(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = (window.location.hash || '').toLowerCase();
  if (hash === '#order' || hash.startsWith('#order?')) return true;
  const params = new URLSearchParams(window.location.search);
  return params.get('view') === 'order';
}
