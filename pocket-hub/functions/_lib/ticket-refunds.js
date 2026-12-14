/* Refunds for tickets that Aiva sold through an authorised distributor (Aiva Train and Aiva Tram).
   The distributor took the payment in its own payment session, so only the distributor can return it. Aiva asks
   for the refund the fare conditions allow, shows it to the traveller, and cancels the ticket only after they
   confirm. Aiva never promises more than the distributor quotes.

   Gateway contract, extending the /fares and /orders contract in rail-sales.js:
     POST /orders/{orderId}/refund-quote  {email}          -> {refundable, amount, fee, currency, conditions,
                                                              quoteId, expires}
     POST /orders/{orderId}/refunds       {email, quoteId} -> {status, amount, fee, currency, destination,
                                                              reference, reason}
       status: REFUNDED        the ticket is cancelled and the money has been returned
               REFUND_PENDING  the ticket is cancelled and the refund is on its way
               REJECTED        nothing changed: the ticket stays valid (reason says why)
   The distributor must check that the email is the one on the order. Aiva also requires a refund token, signed
   with the gateway secret when the ticket is issued and kept only on the buyer's device, so someone who learns
   an order reference and an email still cannot cancel the ticket. A traveller who has lost that device contacts
   Aiva, which handles the refund with the distributor. */

const clean = (s, n = 80) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const code = (v) => (/^[A-Za-z]{3}$/.test(String(v ?? '').trim()) ? String(v).trim().toUpperCase() : '');

/* The order reference exactly as the distributor issued it (the refund token is signed over it). */
export const orderRef = (s) => (typeof s === 'string' && s.length <= 80 && /[A-Za-z0-9]/.test(s) && !/[\u0000-\u001f<>]/.test(s) ? s : '');
export const buyerEmail = (s) => {
  const v = clean(s, 190);
  return /^[^\s@]{1,64}@[^\s@]{1,120}\.[^\s@]{2,}$/.test(v) ? v : '';
};

export async function refundToken(scope, orderId, secret) {
  if (!secret || !orderId) return '';
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`aiva-refund:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${scope}:${orderId}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* Compares in constant time, so the check does not reveal how much of a guessed token was right. */
export function sameToken(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string' || !expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/* A quote can be accepted only when the distributor names the amount, the currency and the quote itself.
   A "refundable" reply without them is reported as unconfirmed, never as a refund the traveller will get. */
export function shapeRefundQuote(d) {
  const amount = num(d?.amount), currency = code(d?.currency), quoteId = clean(d?.quoteId, 200);
  const refundable = d?.refundable === true && amount !== null && !!currency && !!quoteId;
  return {
    refundable, unconfirmed: d?.refundable === true && !refundable,
    amount: refundable ? amount : null, fee: refundable ? num(d?.fee) : null, currency: refundable ? currency : '',
    quoteId: refundable ? quoteId : '', conditions: clean(d?.conditions, 400), expires: clean(d?.expires, 40)
  };
}

const STATUS = { REFUNDED: 'REFUNDED', REFUND_PENDING: 'REFUND_PENDING', PENDING: 'REFUND_PENDING', REJECTED: 'REJECTED', DECLINED: 'REJECTED' };
export function shapeRefund(d) {
  return {
    status: STATUS[String(d?.status ?? '').trim().toUpperCase()] || 'UNKNOWN',
    amount: num(d?.amount), fee: num(d?.fee), currency: code(d?.currency),
    destination: clean(d?.destination, 80), reference: clean(d?.reference, 80), reason: clean(d?.reason, 200)
  };
}
