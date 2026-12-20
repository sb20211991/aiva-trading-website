/* Aiva Tap to Pay — contactless payments on the owner's phone (aivatrading.uk/merchant-tools/tap).
   The owner types the amount; the page opens Square's own Point of Sale app with that amount already entered
   (Square Point of Sale API for mobile web). With Tap to Pay switched on in Square, the customer taps their card,
   phone or watch on the owner's phone, Square takes the payment into the same Square account as Aiva Pay, and
   Square returns to aivatrading.uk/merchant-tools/tap with the result. No card data ever reaches Aiva.
   Owner's instruction (20 Dec 2026): contactless on the phone, simple, no QR code.
   Two small endpoints:
     GET /api/tap-config        Square application ID (public by design) and the callback address the page must use.
     GET /api/tap-check?id=…    Whether Square has completed that transaction, and its amount (shown on the result). */
import { respond, withSquareCredentials, squareConfigured, squareEnvName, squareFetch } from './commerce.js';

const str = (x) => (typeof x === 'string' ? x.trim() : '');
export const TAP_CALLBACK_URL = 'https://aivatrading.uk/merchant-tools/tap';
export const TAP_MIN_PENCE = 100;
export const TAP_MAX_PENCE = 1000000; // £10,000 input ceiling; Square applies its own limits on top
const APP_ID = /^sq0idp-[A-Za-z0-9_-]{10,80}$/;
const TRANSACTION_ID = /^[A-Za-z0-9_-]{8,80}$/;

/* The Point of Sale API has no Sandbox, so Tap to Pay only runs on the production Square account. */
function squareEnv(env) {
  const e = withSquareCredentials(env);
  return squareConfigured(e) && squareEnvName(e) === 'production' ? e : null;
}

let appCache = { at: 0, key: '', id: '' };
/* The application ID belongs to the Square developer app whose access token Aiva already uses. SQUARE_APPLICATION_ID
   (a plain variable) wins when set; otherwise Square's token-status endpoint reports it. */
export async function squareApplicationId(env) {
  const explicit = str(env.SQUARE_APPLICATION_ID);
  if (APP_ID.test(explicit)) return explicit;
  const e = squareEnv(env);
  if (!e) return '';
  const key = str(e.SQUARE_ACCESS_TOKEN).slice(-10);
  if (appCache.id && appCache.key === key && Date.now() - appCache.at < 3600000) return appCache.id;
  const r = await squareFetch(e, '/oauth2/token/status', { method: 'POST' });
  const id = str(r.data?.client_id);
  if (!r.ok || !APP_ID.test(id)) {
    console.error('tap-to-pay: application id unavailable', r.status, r.data?.errors?.[0]?.code);
    return '';
  }
  appCache = { at: Date.now(), key, id };
  return id;
}

export async function handleTapConfig(request, env) {
  if (request.method !== 'GET') return respond({ error: 'Method not allowed.' }, 405);
  let applicationId = '';
  try { applicationId = await squareApplicationId(env); } catch (e) { console.error('tap-to-pay config', String(e)); }
  return respond({
    ready: !!applicationId,
    applicationId: applicationId || null,
    callbackUrl: str(env.TAP_CALLBACK_URL) || TAP_CALLBACK_URL,
    currency: 'GBP',
    minPence: TAP_MIN_PENCE,
    maxPence: TAP_MAX_PENCE
  });
}

/* A Point of Sale transaction ID is the Square order ID. Only this Square account's own orders can be read with its
   token, and the answer holds no card or customer details: just whether it is paid, the amount and the time. */
export async function handleTapCheck(request, env) {
  if (request.method !== 'GET') return respond({ error: 'Method not allowed.' }, 405);
  const id = str(new URL(request.url).searchParams.get('id'));
  if (!TRANSACTION_ID.test(id)) return respond({ error: 'Invalid payment reference.' }, 400);
  const e = squareEnv(env);
  if (!e) return respond({ found: false, error: 'Square is not connected.' }, 503);
  let r;
  try { r = await squareFetch(e, '/v2/orders/' + encodeURIComponent(id)); } catch { return respond({ found: false, error: 'Square could not be reached.' }, 502); }
  const order = r.data?.order;
  if (!r.ok || !order || order.id !== id) return respond({ found: false }, r.status === 404 ? 404 : 200);
  const total = order.total_money || {};
  const tenders = Array.isArray(order.tenders) ? order.tenders : [];
  const paid = order.state === 'COMPLETED' && total.currency === 'GBP' &&
    Number.isSafeInteger(total.amount) && total.amount > 0 &&
    tenders.some(t => t.type === 'CARD' && (!t.card_details?.status || t.card_details.status === 'CAPTURED'));
  return respond({
    found: true,
    paid,
    amountPence: Number.isSafeInteger(Number(total.amount)) ? Number(total.amount) : null,
    currency: str(total.currency) || 'GBP',
    at: str(order.closed_at) || str(order.updated_at) || str(order.created_at) || null
  });
}
