/* POST /api/travel/flight-book — in-app flight booking through Nuitee (LiteAPI flights) with the Nuitee payment SDK.
   {action:'verify', offerId} -> live fare, changes and expiry.
   {action:'prebook', offerId, contact, passengers} -> prebookId, transactionId and the payment-form secret, plus the final price.
   {action:'book', prebookId, transactionId} -> booking reference and airline status (after the SDK payment; idempotent per prebook).
   {action:'services', prebookId, selected:[{passengerIndex, serviceId, quantity}]} -> attaches the chosen extras (seats, bags,
       meals, priority boarding... as offered by the airline in the prebook's servicesAttachable) and returns a NEW payment intent
       for the new total. The full list is sent every time; [] clears it.
   {action:'status', bookingId, email} -> latest airline status and PNR (the booking's contact email must match).
   {action:'cancelQuote'|'cancel', bookingId, email, token} -> airline refund quote, then cancellation (token from the book reply,
       so only the device that booked can cancel; the contact email must also match). Refunds follow the fare rules.
   Sandbox keys make test bookings only. A production key books for real only when FLIGHT_BOOKING_LIVE is "true". */
import { isSandboxKey } from '../../_lib/travel.js';
import { json, allowedOrigin, clean, id, email, readinessCheck, cancelToken } from './hotel-book.js';

const API = 'https://api.liteapi.travel/v3.0';
const day = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && Number.isFinite(Date.parse(s)) ? s : '';
const cc = (s) => /^[A-Z]{2}$/.test(String(s || '').toUpperCase()) ? String(s).toUpperCase() : '';
const name = (s) => { const v = clean(s, 50); return /^[\p{L}][\p{L}' .-]*$/u.test(v) ? v : ''; };

async function call(method, path, body, env, fetcher, timeout) {
  const res = await fetcher(`${API}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(timeout),
    headers: { 'X-API-Key': env.LITEAPI_KEY, 'Content-Type': 'application/json', Accept: 'application/json' } });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON upstream reply */ }
  if (!res.ok || data?.error) throw Object.assign(new Error(clean(data?.error?.description || data?.error?.message || data?.message || `HTTP ${res.status}`, 200)), { status: res.status });
  const d = data?.data ?? data;
  return Array.isArray(d) ? d[0] : d;
}
const findKey = (o, k, depth = 0) => {
  if (!o || typeof o !== 'object' || depth > 6) return '';
  if (typeof o[k] === 'string' && o[k]) return o[k];
  for (const v of Object.values(o)) { const r = findKey(v, k, depth + 1); if (r) return r; }
  return '';
};
const segs = (j) => (j?.segments || []).map((s) => ({ from: s.originCode, to: s.destinationCode, departing: s.departureTime, arriving: s.arrivalTime,
  airline: s.carrier?.marketingName || '', flight: `${s.carrier?.marketingCode || ''}${s.flight?.marketingNumber || ''}` }));
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
/* Customer price breakdown from LiteAPI FlightPrice (base and taxes are supplier values; total is what the customer pays). */
export const breakdown = (d) => (d && Number.isFinite(Number(d.total))
  ? { base: num(d.base), taxes: num(d.taxes), fees: num(d.fees), total: Number(d.total), currency: d.currency || '' } : null);
export const shapeBookedServices = (list) => (Array.isArray(list) ? list : []).filter((x) => x?.serviceId).slice(0, 80).map((x) => ({
  name: clean(x.name, 80), category: clean(x.category, 30), passengerIndex: Number.isInteger(x.passengerIndex) ? x.passengerIndex : null,
  quantity: Number.isInteger(x.quantity) ? x.quantity : 1, price: num(x.pricing?.display?.amount), currency: x.pricing?.display?.currency || '' }));
export const shapeFlightBooking = (raw) => {
  const b = raw?.booking || raw || {}, p = b.journey?.pricing?.display || b.pricing?.display || {};
  return { bookingId: b.bookingId || '', bookingRef: b.bookingRef || '', status: b.status || '', pnr: b.pnr || findKey(b, 'pnr'),
    price: Number(p.total ?? b.price), currency: p.currency || b.currency || '', segments: segs(b.journey), paymentScheduledAt: b.paymentScheduledAt || '',
    ticketedAt: b.ticketData?.ticketedAt || '', ticketId: b.ticketData?.confirmationId || '', services: shapeBookedServices(b.bookedServices) };
};

/* Ancillary extras the airline offers on this prebook (LiteAPI servicesAttachable). Only categories LiteAPI documents are passed on,
   every price is the supplier's (amount 0 = included), and nothing is shown that the airline did not return. */
export const SERVICE_CATEGORIES = { seat: 'Seat selection', baggage: 'Extra baggage', meal: 'Meals', priority: 'Priority boarding',
  lounge: 'Lounge access', assistance: 'Special assistance', wifi_entertainment: 'Wi-Fi & entertainment', pet: 'Travelling with a pet' };
const SERVICE_ID = /^[A-Za-z0-9+/=_\-]{4,600}$/;
export function shapeServices(sa, segments = []) {
  if (!sa || !Array.isArray(sa.groups)) return null;
  const route = Object.fromEntries((Array.isArray(segments) ? segments : []).filter((g) => g?.segmentKey).map((g) => [g.segmentKey, `${g.originCode || ''}→${g.destinationCode || ''}`]));
  const groups = sa.groups.filter((g) => g && SERVICE_CATEGORIES[g.category]).map((g) => ({
    category: g.category, label: clean(g.label, 60) || SERVICE_CATEGORIES[g.category], available: g.available !== false,
    services: (Array.isArray(g.services) ? g.services : []).filter((x) => typeof x?.serviceId === 'string' && SERVICE_ID.test(x.serviceId)).slice(0, 900).map((x) => {
      const st = x.metadata?.seat, bg = x.metadata?.baggage, d = x.pricing?.display || {};
      return { id: x.serviceId, name: clean(x.name, 80), passengerType: /^(ALL|ADT|CHD|INF)$/.test(x.passengerType || '') ? x.passengerType : 'ALL',
        segment: clean(x.segmentKey, 200), route: route[x.segmentKey] || '', price: num(d.amount), currency: d.currency || '',
        ...(st ? { seat: { row: num(st.seatRow), column: clean(st.seatColumn, 3), number: clean(st.seatNumber, 6), position: clean(st.position, 20), type: clean(st.seatType, 30), available: st.available !== false } } : {}),
        ...(bg ? { bag: { type: clean(bg.bagType, 20), pieces: num(bg.pieces), weightKg: num(bg.weightKg), max: Number.isInteger(bg.maxQuantity) && bg.maxQuantity > 0 ? Math.min(bg.maxQuantity, 9) : 1 } } : {}) };
    }).filter((x) => x.price !== null)
  })).filter((g) => g.services.length);
  const rules = (Array.isArray(sa.metadata?.ancillaryExclusions) ? sa.metadata.ancillaryExclusions : []).filter((r) => Array.isArray(r?.serviceIds))
    .map((r) => ({ type: clean(r.type, 30), scope: clean(r.scope, 30), reason: clean(r.reason, 200), ids: r.serviceIds.filter((x) => typeof x === 'string' && SERVICE_ID.test(x)) }));
  return groups.length ? { groups, rules, expiresAt: sa.expiresAt || '' } : null;
}
export function selectedServices(list) {
  if (!Array.isArray(list) || list.length > 80) return null;
  const out = [];
  for (const x of list) {
    const serviceId = typeof x?.serviceId === 'string' && SERVICE_ID.test(x.serviceId) ? x.serviceId : '';
    const passengerIndex = Number(x?.passengerIndex), quantity = Number(x?.quantity ?? 1);
    if (!serviceId || !Number.isInteger(passengerIndex) || passengerIndex < 0 || passengerIndex > 8 || !Number.isInteger(quantity) || quantity < 1 || quantity > 9) return null;
    out.push({ passengerIndex, serviceId, quantity });
  }
  return out;
}
const money = (o) => num(o?.display?.amount);
export const shapeCancelQuote = (q) => ({
  confidence: q?.confidence || 'unknown', refundable: q?.isRefundable ?? null, voidable: q?.isVoidable ?? null,
  refund: money(q?.refund), penalty: money(q?.penalty), currency: q?.refund?.display?.currency || q?.penalty?.display?.currency || '',
  penalties: (Array.isArray(q?.penalties) ? q.penalties : []).slice(0, 10).map((x) => ({ type: clean(x?.type, 40), description: clean(x?.description, 200), amount: money(x?.pricing) })),
  tickets: (Array.isArray(q?.tickets) ? q.tickets : []).slice(0, 18).map((t) => ({ number: clean(t?.ticketNumber, 30), status: clean(t?.status, 30) })).filter((t) => t.number)
});
export const flightCancelToken = (bookingId, env) => cancelToken(`flight:${bookingId}`, env);
async function owned(body, env, fetcher) {
  const bookingId = id(body.bookingId), mail = email(clean(body.email, 254));
  if (!bookingId || !mail) return { error: json({ error: 'Enter the booking reference and the email used to book.' }, 400) };
  if (typeof body.token !== 'string' || body.token !== await flightCancelToken(bookingId, env))
    return { error: json({ error: 'This booking can only be cancelled from the device it was booked on, or through support.' }, 403) };
  const raw = await call('GET', `/flights/bookings/${encodeURIComponent(bookingId)}`, null, env, fetcher, 20000);
  if (findKey(raw, 'email').toLowerCase() !== mail.toLowerCase()) return { error: json({ error: 'No booking found for this reference and email.' }, 404) };
  return { bookingId, booking: shapeFlightBooking(raw) };
}
export function passengers(list) {
  if (!Array.isArray(list) || !list.length || list.length > 9) return null;
  const out = [];
  for (const p of list) {
    const type = [0, 1, 2].includes(Number(p?.passengerType)) ? Number(p.passengerType) : -1;
    const v = { passengerType: type, firstName: name(p?.firstName), lastName: name(p?.lastName), birthday: day(p?.birthday),
      gender: /^[MF]$/.test(p?.gender || '') ? p.gender : '', nationality: cc(p?.nationality) };
    if (type < 0 || Object.values(v).some((x) => x === '')) return null;
    const doc = String(p?.documentNumber || '').replace(/\s/g, '').toUpperCase();
    if (doc) {
      if (!/^[A-Z0-9]{5,20}$/.test(doc) || !day(p.documentExpiry) || !cc(p.documentIssueCountry)) return null;
      Object.assign(v, { documentType: 'passport', documentNumber: doc, documentExpiry: p.documentExpiry, documentIssueCountry: cc(p.documentIssueCountry) });
    }
    out.push(v);
  }
  return out.some((p) => p.passengerType === 0) ? out : null;
}
export function contact(c) {
  const v = { firstName: name(c?.firstName), lastName: name(c?.lastName), email: email(clean(c?.email, 254)),
    phoneCountryCode: String(c?.phoneCountryCode || '').replace(/\D/g, '').slice(0, 4), phoneNumber: String(c?.phoneNumber || '').replace(/\D/g, '').slice(0, 15) };
  return Object.values(v).every(Boolean) && v.phoneNumber.length >= 5 ? v : null;
}

export async function onRequestPost({ request, env }, fetcher = fetch) {
  if (!allowedOrigin(request)) return json({ error: 'Origin not allowed' }, 403);
  if (!env?.LITEAPI_KEY) return json({ error: 'Flight booking is not connected yet (Nuitee key missing).' }, 503);
  const testMode = isSandboxKey(env.LITEAPI_KEY);
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 20000)); } catch { return json({ error: 'Invalid request' }, 400); }
  if (!testMode && env.FLIGHT_BOOKING_LIVE !== 'true' && !(body?.action === 'verify' && readinessCheck(request, env)))
    return json({ error: 'Real flight tickets are waiting for the owner\'s approval with Nuitee to take live payments. Nothing was booked or charged.', blocked: 'approval' }, 403);
  try {
    if (body?.action === 'verify') {
      const offerId = id(body.offerId);
      if (!offerId) return json({ error: 'Choose a flight first.' }, 400);
      const v = await call('POST', '/flights/verify', { offerId }, env, fetcher, 30000);
      const p = v?.journey?.pricing?.display || {};
      return json({ offerId, price: Number(p.total), currency: p.currency || '', changes: v?.changes || null, expires: v?.journey?.expiration || '', testMode });
    }
    if (body?.action === 'prebook') {
      const offerId = id(body.offerId), c = contact(body.contact), pax = passengers(body.passengers);
      if (!offerId) return json({ error: 'Choose a flight first.' }, 400);
      if (!c) return json({ error: 'Enter the contact first name, last name, email and phone number.' }, 400);
      if (!pax) return json({ error: 'Enter every traveller\'s name, date of birth, gender and nationality exactly as on the passport.' }, 400);
      const p = await call('POST', '/flights/prebooks', { offerId, usePaymentSdk: true, contact: c, passengers: pax }, env, fetcher, 45000);
      if (!p?.prebookId || !p.transactionId || !p.secretKey) return json({ error: 'This fare is no longer available. Please choose another flight.' }, 409);
      const d = p.booking?.journey?.pricing?.display || {};
      return json({ prebookId: p.prebookId, transactionId: p.transactionId, secretKey: p.secretKey, price: Number(p.price ?? d.total), currency: p.currency || d.currency || '',
        segments: segs(p.booking?.journey), breakdown: breakdown(d), services: shapeServices(p.servicesAttachable, p.booking?.journey?.segments), testMode, paymentEnv: testMode ? 'sandbox' : 'live' });
    }
    if (body?.action === 'services') {
      const prebookId = id(body.prebookId), selected = selectedServices(body.selected);
      if (!prebookId) return json({ error: 'Booking reference missing. Please start again.' }, 400);
      if (!selected) return json({ error: 'Those extras could not be read. Please choose them again.' }, 400);
      const p = await call('POST', `/flights/prebooks/${encodeURIComponent(prebookId)}/services`, { selectedServices: selected }, env, fetcher, 45000);
      if (!p?.transactionId || !p.secretKey) return json({ error: 'The airline could not add these extras. Change your selection or continue without them.' }, 409);
      const d = p.booking?.journey?.pricing?.display || {};
      return json({ prebookId: p.prebookId || prebookId, transactionId: p.transactionId, secretKey: p.secretKey, price: Number(p.price ?? d.total), currency: p.currency || d.currency || '',
        breakdown: breakdown(d), attached: shapeBookedServices(p.booking?.bookedServices), testMode, paymentEnv: testMode ? 'sandbox' : 'live' });
    }
    if (body?.action === 'book') {
      const prebookId = id(body.prebookId), transactionId = id(body.transactionId);
      if (!prebookId || !transactionId) return json({ error: 'Booking reference missing. Please start again.' }, 400);
      const b = await call('POST', '/flights/bookings', { prebookId, clientReference: `aiva-${prebookId}`.slice(0, 64), payment: { method: 'TRANSACTION_ID', transactionId } }, env, fetcher, 90000);
      const s = shapeFlightBooking(b);
      if (!s.bookingId) return json({ error: 'The airline did not confirm the booking. Check "My bookings" before trying again; retrying never charges twice.' }, 503);
      return json({ ...s, cancelToken: await flightCancelToken(s.bookingId, env), testMode });
    }
    if (body?.action === 'status') {
      const bookingId = id(body.bookingId), mail = email(clean(body.email, 254));
      if (!bookingId || !mail) return json({ error: 'Booking reference and email are needed.' }, 400);
      const raw = await call('GET', `/flights/bookings/${encodeURIComponent(bookingId)}`, null, env, fetcher, 20000);
      if (findKey(raw, 'email').toLowerCase() !== mail.toLowerCase()) return json({ error: 'No booking found for this reference and email.' }, 404);
      return json({ ...shapeFlightBooking(raw), testMode });
    }
    if (body?.action === 'cancelQuote') {
      const o = await owned(body, env, fetcher);
      if (o.error) return o.error;
      if (/CANCEL/.test(o.booking.status)) return json({ bookingId: o.bookingId, status: o.booking.status, already: true, testMode });
      const q = await call('GET', `/flights/bookings/${encodeURIComponent(o.bookingId)}/cancellations`, null, env, fetcher, 30000);
      return json({ bookingId: o.bookingId, ...shapeCancelQuote(q), testMode });
    }
    if (body?.action === 'cancel') {
      const o = await owned(body, env, fetcher);
      if (o.error) return o.error;
      if (/CANCEL/.test(o.booking.status)) return json({ bookingId: o.bookingId, status: o.booking.status, already: true, testMode });
      const c = await call('POST', `/flights/bookings/${encodeURIComponent(o.bookingId)}/cancellations`, null, env, fetcher, 60000);
      const pending = c?.status === 'CONFIRMED';
      return json({ bookingId: o.bookingId, status: pending ? 'CANCEL_PENDING' : (c?.status || 'CANCELLED'), pending,
        fee: num(c?.cancellation_fee), refund: num(c?.refund_amount), currency: c?.currency || '', destination: c?.destination || '',
        vouchers: (Array.isArray(c?.vouchers) ? c.vouchers : []).slice(0, 9).map((v) => ({ code: clean(v?.code, 40), airline: clean(v?.airline, 3), amount: money(v?.pricing), expires: clean(v?.expiresAt, 10) })), testMode });
    }
    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    const timeout = e.name === 'TimeoutError';
    return json({ error: timeout ? 'The airline took too long to answer. Check "My bookings" before trying again.' : (e.message || 'Booking failed.'),
      upstream: e.status || (timeout ? 'timeout' : 'error') }, e.status >= 400 && e.status < 500 ? 409 : 503);
  }
}
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
