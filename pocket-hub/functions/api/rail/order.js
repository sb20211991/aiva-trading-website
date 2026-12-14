/* POST /api/rail/order
   {action:'order', quoteId, passengers:[{firstName,lastName,email}], paymentToken}
   Completes an in-app rail purchase through the authorised distributor that quoted the fare and took the
   payment in its own session (card, Apple Pay or Google Pay where the distributor supports them). The
   reply is the digital ticket Aiva renders, including the distributor's barcode / QR payload, and the refund
   token the buyer's device keeps with the ticket.
   {action:'refundQuote', orderId, email, token} -> what the fare conditions refund. Nothing changes yet.
   {action:'refund', orderId, email, token, quoteId} -> cancels the ticket and refunds the quoted amount.
   Refunds need the token from the order reply and the email on the ticket (see ticket-refunds.js).
   With no distributor contract in place the endpoint refuses honestly: nothing is sold, charged, cancelled
   or invented. */
import { json } from '../../_lib/emergency.js';
import { salesStatus, createOrder, refundQuote, requestRefund, sameOrigin } from '../../_lib/rail-sales.js';
import { refundToken, sameToken, orderRef, buyerEmail } from '../../_lib/ticket-refunds.js';

const email = (s) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(s || '');
const clean = (s, n = 80) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const REFUND_ACTIONS = ['refundQuote', 'refund'];

export async function onRequestPost({ request, env }, fetcher = fetch) {
  if (!sameOrigin(request)) return json({ error: 'Origin not allowed' }, 403);
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 12000)); } catch { body = null; }
  const refund = REFUND_ACTIONS.includes(body?.action);
  const sales = salesStatus(env);
  if (!sales.available) {
    return json({ error: refund
      ? 'No authorised rail distributor is connected, so Aiva cannot process this refund. Nothing was changed. Contact Aiva with your order reference.'
      : 'Rail ticket sales are not enabled in Aiva yet: no authorised rail distributor is connected, so nothing was sold or charged.',
    restriction: sales }, 503);
  }
  if (!body) return json({ error: 'Invalid request' }, 400);
  if (refund) return refundAction(body, env, sales, fetcher);
  if (body?.action !== 'order') return json({ error: 'Unknown action' }, 400);
  const quoteId = clean(body.quoteId, 200), paymentToken = clean(body.paymentToken, 400);
  const passengers = (Array.isArray(body.passengers) ? body.passengers : []).map((p) => ({
    firstName: clean(p?.firstName, 40), lastName: clean(p?.lastName, 40), email: clean(p?.email, 190)
  }));
  if (!quoteId || !paymentToken) return json({ error: 'The fare quote or the payment session is missing. Please choose the journey again.' }, 400);
  if (!passengers.length || passengers.some((p) => !p.firstName || !p.lastName || !email(p.email))) {
    return json({ error: 'Enter each traveller’s first name, last name and email.' }, 400);
  }
  try {
    const ticket = await createOrder(env, { quoteId, passengers, paymentToken }, fetcher);
    return json({ ...ticket, refundToken: await refundToken('rail', ticket.orderId, env.RAIL_SALES_GATEWAY_KEY),
      provider: sales.provider, retrieved: new Date().toISOString() });
  } catch (e) {
    const timeout = e?.name === 'TimeoutError';
    return json({ error: timeout ? 'The distributor took too long to confirm. Check “My tickets” before trying again.' : (e.message || 'The ticket could not be issued.'),
      upstream: e?.status || (timeout ? 'timeout' : 'error') }, timeout || e?.status >= 500 ? 503 : 409);
  }
}

async function refundAction(body, env, sales, fetcher) {
  const orderId = orderRef(body.orderId), mail = buyerEmail(body.email);
  if (!orderId || !mail) return json({ error: 'The order reference or the email on the ticket is missing.' }, 400);
  if (!sameToken(body.token, await refundToken('rail', orderId, env.RAIL_SALES_GATEWAY_KEY))) {
    return json({ error: 'This ticket can only be refunded from the device it was bought on. Contact Aiva with your order reference for help.' }, 403);
  }
  try {
    if (body.action === 'refundQuote') {
      return json({ orderId, ...await refundQuote(env, { orderId, email: mail }, fetcher), provider: sales.provider });
    }
    const quoteId = clean(body.quoteId, 200);
    if (!quoteId) return json({ error: 'Check the refund amount first, then confirm it.' }, 400);
    return json({ orderId, ...await requestRefund(env, { orderId, email: mail, quoteId }, fetcher), provider: sales.provider });
  } catch (e) {
    const timeout = e?.name === 'TimeoutError';
    return json({ error: timeout ? 'The distributor took too long to answer. Check your ticket before trying again.' : (e.message || 'The refund could not be processed.'),
      upstream: e?.status || (timeout ? 'timeout' : 'error') }, timeout || e?.status >= 500 ? 503 : 409);
  }
}
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
