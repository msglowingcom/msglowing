/**
 * Secure Cloudflare Worker proxy for MS Glowing:
 *   1) Text.lk SMS API v3   (POST /)
 *   2) Koombiyo API v2      (POST /koombiyo/*)
 *
 * Keeps ALL API keys & passwords strictly server-side (never exposed in GitHub Pages).
 *
 * Required Environment Secrets / Variables in Cloudflare Worker Settings:
 *   - FIREBASE_WEB_API_KEY (Secret)  Your Firebase project's Web API key (for ID token verification)
 *   - ALLOWED_ORIGINS      (Text)    Comma-separated allowed site origins
 *                                    e.g. https://msglowing.com,https://msglowingcom.github.io
 *   - ADMIN_EMAILS         (Text)    Comma-separated allowed admin/staff emails (lowercase)
 *
 * Text.lk SMS (optional if using SMS):
 *   - TEXTLK_API_TOKEN     (Secret)  Your Text.lk Bearer API token
 *   - DEFAULT_SENDER_ID    (Text)    Optional default sender ID, e.g. TextLKDemo
 *
 * Koombiyo Delivery API v2 (optional if using Koombiyo):
 *   - KOOMBIYO_API_KEY     (Secret)  Your Koombiyo Merchant API Key
 *   - KOOMBIYO_PASSWORD    (Secret)  Your Koombiyo API Password
 */

const TEXTLK_SEND_URL = 'https://app.text.lk/api/v3/sms/send';
const KOOMBIYO_BASE_URL = 'https://client.koombiyodelivery.lk/clientapi/v2';
const MAX_MESSAGES_PER_REQUEST = 50;
const MAX_KOOMBIYO_BATCH = 50;
const ALLOWED_POD_FORMATS = new Set(['POD', 'A6', 'THERMAL', 'DOT', 'CUSTOM']);

// Module-level JWT cache (reused across warm requests inside the same Worker isolate)
let koombiyoSession = {
  accessToken: '',
  refreshToken: '',
  expiresAt: 0,
};

function normalizeOrigin(raw) {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function parseList(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim().replace(/^['"]+|['"]+$/g, ''))
    .filter(Boolean);
}

function getCorsHeaders(origin, allowedOrigins) {
  const cleanOrigin = normalizeOrigin(origin);
  const allowedNormalized = allowedOrigins.map(normalizeOrigin).filter(Boolean);
  const isAllowed = cleanOrigin && allowedNormalized.includes(cleanOrigin);
  if (!isAllowed) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers': 'Content-Disposition, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(body, status, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...(corsHeaders || {}),
    },
  });
}

function emailToKey(email) {
  return String(email || '')
    .trim()
    .toLowerCase()
    .replace(/\./g, '_')
    .replace(/@/g, '__at__')
    .replace(/\+/g, '__plus__');
}

async function hasStaffOrAdminRoleInFirestore(idToken, email, env) {
  const projectId = env.FIREBASE_PROJECT_ID || 'gen-lang-client-0513871220';
  const databaseId = env.FIRESTORE_DATABASE_ID || 'ai-studio-msglowingcom-86bc800b-c6a5-452e-ab4c-05a82c75c815';
  const key = emailToKey(email);
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/staffRoles/${encodeURIComponent(key)}`;
  try {
    const res = await fetch(docUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return false;
    const data = await res.json();
    const roleVal = data && data.fields && data.fields.role ? data.fields.role.stringValue : '';
    return roleVal === 'admin' || roleVal === 'staff';
  } catch {
    return false;
  }
}

async function verifyFirebaseUser(idToken, env) {
  const apiKey = String(env.FIREBASE_WEB_API_KEY || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '');
  if (!apiKey) {
    throw new Error('Server missing FIREBASE_WEB_API_KEY.');
  }
  const verifyUrl = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
    apiKey
  )}`;
  const res = await fetch(verifyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: String(idToken || '').trim() }),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const code =
      (errBody && errBody.error && errBody.error.message) || `HTTP ${res.status}`;
    return {
      ok: false,
      reason: `Invalid or expired login session (${code}). Check FIREBASE_WEB_API_KEY & Worker URL.`,
    };
  }
  const data = await res.json();
  const user = data && Array.isArray(data.users) ? data.users[0] : null;
  if (!user || !user.email || !user.emailVerified) {
    return { ok: false, reason: 'Verified Google account required.' };
  }

  const emailLower = String(user.email).trim().toLowerCase();
  const allowedEmails = parseList(env.ADMIN_EMAILS).map((e) => e.toLowerCase());
  const bootstrapAdmins = ['msglowing.com@gmail.com'];
  if (allowedEmails.includes(emailLower) || bootstrapAdmins.includes(emailLower)) {
    return { ok: true, user };
  }

  // Automatically honor Admins/Staff added under Team & Logs in Firestore
  const hasFirestoreRole = await hasStaffOrAdminRoleInFirestore(idToken, emailLower, env);
  if (hasFirestoreRole) {
    return { ok: true, user };
  }

  return {
    ok: false,
    reason: `Unauthorized account (${emailLower}). Add it under Team & Logs or Cloudflare ADMIN_EMAILS.`,
  };
}

function normalizePhone94(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (/^947\d{8}$/.test(digits)) return digits;
  if (/^07\d{8}$/.test(digits)) return `94${digits.slice(1)}`;
  if (/^7\d{8}$/.test(digits)) return `94${digits}`;
  return '';
}

function normalizePhone07(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (/^07\d{8}$/.test(digits)) return digits;
  if (/^947\d{8}$/.test(digits)) return `0${digits.slice(2)}`;
  if (/^7\d{8}$/.test(digits)) return `0${digits}`;
  return '';
}

function cleanString(value, maxLen = 200) {
  return String(value ?? '').trim().slice(0, maxLen);
}

// ---------------- Koombiyo v2 Helpers ----------------
function extractTokens(data) {
  const root = data && typeof data === 'object' ? data : {};
  const nested = root.data && typeof root.data === 'object' ? root.data : root;
  const accessToken =
    nested.access_token || nested.accessToken || nested.token || root.access_token || '';
  const refreshToken =
    nested.refresh_token || nested.refreshToken || root.refresh_token || '';
  return {
    accessToken: typeof accessToken === 'string' ? accessToken : '',
    refreshToken: typeof refreshToken === 'string' ? refreshToken : '',
  };
}

async function koombiyoLogin(env) {
  if (!env.KOOMBIYO_API_KEY || !env.KOOMBIYO_PASSWORD) {
    throw new Error(
      'Missing KOOMBIYO_API_KEY or KOOMBIYO_PASSWORD in Cloudflare Worker Secrets.'
    );
  }
  const res = await fetch(`${KOOMBIYO_BASE_URL}/auth_login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      api_key: String(env.KOOMBIYO_API_KEY).trim(),
      password: String(env.KOOMBIYO_PASSWORD),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      data.message || data.error || `Koombiyo login failed (HTTP ${res.status}).`;
    throw new Error(msg);
  }
  const { accessToken, refreshToken } = extractTokens(data);
  if (!accessToken) {
    throw new Error(data.message || 'Koombiyo login did not return an access token.');
  }
  koombiyoSession = {
    accessToken,
    refreshToken,
    expiresAt: Date.now() + 12 * 60 * 1000, // Refresh proactively every 12 minutes
  };
  return koombiyoSession.accessToken;
}

async function koombiyoRefreshOrLogin(env) {
  if (koombiyoSession.refreshToken) {
    try {
      const res = await fetch(`${KOOMBIYO_BASE_URL}/refresh_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refresh_token: koombiyoSession.refreshToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const { accessToken, refreshToken } = extractTokens(data);
        if (accessToken) {
          koombiyoSession = {
            accessToken,
            refreshToken: refreshToken || koombiyoSession.refreshToken,
            expiresAt: Date.now() + 12 * 60 * 1000,
          };
          return accessToken;
        }
      }
    } catch {
      // Fall through to full login
    }
  }
  return koombiyoLogin(env);
}

async function getKoombiyoToken(env) {
  if (koombiyoSession.accessToken && Date.now() < koombiyoSession.expiresAt) {
    return koombiyoSession.accessToken;
  }
  return koombiyoRefreshOrLogin(env);
}

async function koombiyoPost(env, endpointPath, bodyObj, options = {}) {
  let token = await getKoombiyoToken(env);
  const doRequest = (bearer) =>
    fetch(`${KOOMBIYO_BASE_URL}${endpointPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: options.expectPdf ? 'application/pdf, application/json' : 'application/json',
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify(bodyObj || {}),
    });

  let res = await doRequest(token);
  if (res.status === 401) {
    koombiyoSession.expiresAt = 0;
    token = await koombiyoRefreshOrLogin(env);
    res = await doRequest(token);
  }
  return res;
}

function sanitizeKoombiyoOrder(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const codNum = Math.round(Number(o.cod_amount) || 0);
  const valueNum = Math.round(Number(o.product_value) || codNum);
  return {
    waybill_id: cleanString(o.waybill_id, 60),
    order_number: cleanString(o.order_number, 40),
    customer_name: cleanString(o.customer_name, 120),
    customer_phone: normalizePhone07(o.customer_phone),
    customer_address: cleanString(o.customer_address, 400),
    customer_city_id: cleanString(o.customer_city_id, 20),
    customer_city_name: cleanString(o.customer_city_name, 80),
    customer_district_id: cleanString(o.customer_district_id, 20),
    customer_postal_code: cleanString(o.customer_postal_code, 20),
    description: cleanString(o.description, 500),
    cod_amount: String(codNum),
    product_value: String(Math.max(0, valueNum)),
    special_note: cleanString(o.special_note, 300),
  };
}

function validateKoombiyoOrder(order) {
  if (!order.waybill_id) return 'Waybill ID is required.';
  if (!order.order_number) return 'Order number is required.';
  if (!order.customer_name) return 'Customer name is required.';
  if (!order.customer_phone) return 'Valid Sri Lanka mobile number (07XXXXXXXX) is required.';
  if (!order.customer_address) return 'Delivery address is required.';
  if (!order.customer_district_id) return 'Koombiyo district is required.';
  if (!order.customer_city_id || !order.customer_city_name) {
    return 'Koombiyo city is required.';
  }
  if (!order.description) return 'Order description is required.';
  const cod = Number(order.cod_amount);
  if (!Number.isFinite(cod) || cod < 100 || cod > 500000) {
    return 'COD amount must be between LKR 100 and LKR 500,000.';
  }
  return '';
}

async function handleKoombiyoRoute(subPath, payload, env, corsHeaders) {
  try {
    switch (subPath) {
      case '/test': {
        // Force fresh login to verify credentials cleanly
        koombiyoSession = { accessToken: '', refreshToken: '', expiresAt: 0 };
        await koombiyoLogin(env);
        const [distRes, wbRes] = await Promise.all([
          koombiyoPost(env, '/districts', {}),
          koombiyoPost(env, '/active_waybills', {}),
        ]);
        const distData = await distRes.json().catch(() => ({}));
        const wbData = await wbRes.json().catch(() => ({}));
        const districts = Array.isArray(distData.districts)
          ? distData.districts
          : Array.isArray(distData.data?.districts)
            ? distData.data.districts
            : [];
        const waybills = Array.isArray(wbData.waybills)
          ? wbData.waybills
          : Array.isArray(wbData.data?.waybills)
            ? wbData.data.waybills
            : [];
        return jsonResponse(
          {
            ok: true,
            districtCount: districts.length,
            activeWaybillCount: wbData.count ?? wbData.data?.count ?? waybills.length,
          },
          200,
          corsHeaders
        );
      }

      case '/districts': {
        const res = await koombiyoPost(env, '/districts', {});
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/cities': {
        const district_id = cleanString(payload.district_id, 20);
        if (!district_id) {
          return jsonResponse({ error: 'district_id is required.' }, 400, corsHeaders);
        }
        const body = { district_id };
        const city_name = cleanString(payload.city_name, 80);
        if (city_name) body.city_name = city_name;
        const res = await koombiyoPost(env, '/cities', body);
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/active-waybills': {
        const res = await koombiyoPost(env, '/active_waybills', {});
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/delivery-rates': {
        const body = {};
        if (payload.city_id) body.city_id = cleanString(payload.city_id, 20);
        if (payload.zone_id) body.zone_id = cleanString(payload.zone_id, 20);
        if (payload.search) body.search = cleanString(payload.search, 80);
        body.limit = cleanString(payload.limit || '50', 10);
        body.offset = cleanString(payload.offset || '0', 10);
        const res = await koombiyoPost(env, '/delivery_rates', body);
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/add-order': {
        const order = sanitizeKoombiyoOrder(payload);
        const err = validateKoombiyoOrder(order);
        if (err) {
          return jsonResponse({ error: err }, 400, corsHeaders);
        }
        const res = await koombiyoPost(env, '/add_order', order);
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/add-bulk-orders': {
        const rawOrders = Array.isArray(payload.orders) ? payload.orders : [];
        if (rawOrders.length === 0 || rawOrders.length > MAX_KOOMBIYO_BATCH) {
          return jsonResponse(
            { error: `Send between 1 and ${MAX_KOOMBIYO_BATCH} orders per batch.` },
            400,
            corsHeaders
          );
        }
        const cleanOrders = rawOrders.map(sanitizeKoombiyoOrder);
        for (const o of cleanOrders) {
          const err = validateKoombiyoOrder(o);
          if (err) {
            return jsonResponse(
              { error: `Order ${o.order_number || o.waybill_id || ''}: ${err}` },
              400,
              corsHeaders
            );
          }
        }
        const res = await koombiyoPost(env, '/add_bulk_orders', { orders: cleanOrders });
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/delete-order': {
        const waybill_id = cleanString(payload.waybill_id, 60);
        if (!waybill_id) {
          return jsonResponse({ error: 'waybill_id is required.' }, 400, corsHeaders);
        }
        const res = await koombiyoPost(env, '/delete_order', { waybill_id });
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/order-details': {
        const waybill_id = cleanString(payload.waybill_id, 60);
        if (!waybill_id) {
          return jsonResponse({ error: 'waybill_id is required.' }, 400, corsHeaders);
        }
        const res = await koombiyoPost(env, '/order_details', { waybill_id });
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/order-timeline': {
        const waybill_id = cleanString(payload.waybill_id, 60);
        if (!waybill_id) {
          return jsonResponse({ error: 'waybill_id is required.' }, 400, corsHeaders);
        }
        const res = await koombiyoPost(env, '/order_timeline', { waybill_id });
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/customer-success-rate': {
        const customer_phone = normalizePhone07(payload.customer_phone);
        if (!customer_phone) {
          return jsonResponse(
            { error: 'Valid Sri Lanka mobile number (07XXXXXXXX) is required.' },
            400,
            corsHeaders
          );
        }
        const res = await koombiyoPost(env, '/customer_success_rate', { customer_phone });
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/single-pod': {
        const waybill_id = cleanString(payload.waybill_id, 60);
        const format = cleanString(payload.format || 'A6', 16).toUpperCase();
        if (!waybill_id) {
          return jsonResponse({ error: 'waybill_id is required.' }, 400, corsHeaders);
        }
        if (!ALLOWED_POD_FORMATS.has(format)) {
          return jsonResponse({ error: 'Invalid POD format.' }, 400, corsHeaders);
        }
        const res = await koombiyoPost(
          env,
          '/single_pod',
          { waybill_id, format },
          { expectPdf: true }
        );
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || ct.includes('application/json')) {
          const data = await res.json().catch(() => ({ error: `POD error (HTTP ${res.status})` }));
          return jsonResponse(data, res.ok ? 400 : res.status, corsHeaders);
        }
        const pdfBytes = await res.arrayBuffer();
        return new Response(pdfBytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="koombiyo-${waybill_id}-${format}.pdf"`,
            ...corsHeaders,
          },
        });
      }

      case '/bulk-pods': {
        const rawIds = Array.isArray(payload.waybill_ids) ? payload.waybill_ids : [];
        const waybill_ids = rawIds
          .map((id) => cleanString(id, 60))
          .filter(Boolean)
          .slice(0, MAX_KOOMBIYO_BATCH);
        const format = cleanString(payload.format || 'A6', 16).toUpperCase();
        if (waybill_ids.length === 0) {
          return jsonResponse({ error: 'Select at least one waybill ID.' }, 400, corsHeaders);
        }
        if (!ALLOWED_POD_FORMATS.has(format)) {
          return jsonResponse({ error: 'Invalid POD format.' }, 400, corsHeaders);
        }
        const res = await koombiyoPost(
          env,
          '/bulk_pods',
          { waybill_ids, format },
          { expectPdf: true }
        );
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || ct.includes('application/json')) {
          const data = await res.json().catch(() => ({ error: `Bulk POD error (HTTP ${res.status})` }));
          return jsonResponse(data, res.ok ? 400 : res.status, corsHeaders);
        }
        const pdfBytes = await res.arrayBuffer();
        return new Response(pdfBytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="koombiyo-pods-${waybill_ids.length}-${format}.pdf"`,
            ...corsHeaders,
          },
        });
      }

      case '/pending-returns': {
        const res = await koombiyoPost(env, '/pending_returns', {
          limit: cleanString(payload.limit || '50', 10),
          offset: cleanString(payload.offset || '0', 10),
          ...(payload.search ? { search: cleanString(payload.search, 80) } : {}),
        });
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      case '/mark-return-received': {
        const waybill_id = cleanString(payload.waybill_id, 60);
        if (!waybill_id) {
          return jsonResponse({ error: 'waybill_id is required.' }, 400, corsHeaders);
        }
        const res = await koombiyoPost(env, '/return_received', { waybill_id });
        const data = await res.json().catch(() => ({}));
        return jsonResponse(data, res.status, corsHeaders);
      }

      default:
        return jsonResponse({ error: 'Unknown Koombiyo route.' }, 404, corsHeaders);
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Koombiyo proxy error.';
    return jsonResponse({ error: msg }, 502, corsHeaders);
  }
}

// ---------------- Text.lk SMS Handler (Unchanged Behavior) ----------------
async function handleTextLkSms(payload, env, corsHeaders) {
  if (!env.TEXTLK_API_TOKEN) {
    return jsonResponse({ error: 'Server missing TEXTLK_API_TOKEN secret.' }, 500, corsHeaders);
  }

  const senderId = String(payload.senderId || env.DEFAULT_SENDER_ID || 'TextLKDemo').trim();
  if (!/^[A-Za-z0-9 ]{1,11}$/.test(senderId)) {
    return jsonResponse(
      { error: 'Sender ID must be 1–11 letters or numbers.' },
      400,
      corsHeaders
    );
  }

  const incoming = Array.isArray(payload.messages) ? payload.messages : [];
  if (incoming.length === 0 || incoming.length > MAX_MESSAGES_PER_REQUEST) {
    return jsonResponse(
      { error: `Send between 1 and ${MAX_MESSAGES_PER_REQUEST} messages per request.` },
      400,
      corsHeaders
    );
  }

  const results = [];
  for (const item of incoming) {
    const recipient = normalizePhone94(item && item.recipient);
    const message = String((item && item.message) || '').trim().slice(0, 480);
    const orderId = item && item.orderId ? String(item.orderId).slice(0, 128) : undefined;

    if (!recipient || !message) {
      results.push({
        orderId,
        recipient: recipient || 'invalid',
        ok: false,
        error: !recipient ? 'Invalid Sri Lanka mobile number' : 'Empty message',
      });
      continue;
    }

    try {
      const smsRes = await fetch(TEXTLK_SEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.TEXTLK_API_TOKEN}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          recipient,
          sender_id: senderId,
          type: 'plain',
          message,
        }),
      });
      const smsData = await smsRes.json().catch(() => ({}));
      if (smsRes.ok && smsData.status !== 'error') {
        results.push({ orderId, recipient, ok: true });
      } else {
        results.push({
          orderId,
          recipient,
          ok: false,
          error: smsData.message || `Text.lk error (HTTP ${smsRes.status})`,
        });
      }
    } catch {
      results.push({ orderId, recipient, ok: false, error: 'Network error calling Text.lk' });
    }
  }

  const sentCount = results.filter((r) => r.ok).length;
  return jsonResponse(
    {
      sentCount,
      failedCount: results.length - sentCount,
      results,
    },
    200,
    corsHeaders
  );
}

// ---------------- Main Fetch Entry ----------------
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowedOrigins = parseList(env.ALLOWED_ORIGINS);
    const corsHeaders = getCorsHeaders(origin, allowedOrigins);

    if (request.method === 'OPTIONS') {
      if (!corsHeaders) {
        return new Response('Forbidden origin', { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (!corsHeaders) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, {});
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed.' }, 405, corsHeaders);
    }

    const authHeader = request.headers.get('Authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return jsonResponse({ error: 'Missing Authorization bearer token.' }, 401, corsHeaders);
    }

    try {
      const authResult = await verifyFirebaseUser(match[1].trim(), env);
      if (!authResult.ok) {
        return jsonResponse({ error: authResult.reason || 'Unauthorized account.' }, 403, corsHeaders);
      }
    } catch {
      return jsonResponse({ error: 'Auth verification failed.' }, 500, corsHeaders);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body.' }, 400, corsHeaders);
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (path.startsWith('/koombiyo/')) {
        return await handleKoombiyoRoute(path.slice('/koombiyo'.length), payload, env, corsHeaders);
      }
      return await handleTextLkSms(payload, env, corsHeaders);
    } catch (error) {
      return jsonResponse(
        { error: error instanceof Error ? error.message : 'Unexpected Worker error.' },
        500,
        corsHeaders
      );
    }
  },
};
