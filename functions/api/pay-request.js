import { handlePayRequest } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handlePayRequest(context.request, context.env);
}
