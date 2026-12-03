import { handlePayCheckout } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handlePayCheckout(context.request, context.env);
}
