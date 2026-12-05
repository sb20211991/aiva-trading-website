import { handleStripePayWebhook } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handleStripePayWebhook(context.request, context.env);
}
