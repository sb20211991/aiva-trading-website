import { handlePaypalReturn } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handlePaypalReturn(context.request, context.env);
}
