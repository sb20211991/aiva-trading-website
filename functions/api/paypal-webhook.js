import { handlePaypalWebhook } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handlePaypalWebhook(context.request, context.env);
}
