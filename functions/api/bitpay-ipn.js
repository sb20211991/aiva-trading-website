import { handleBitpayIpn } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handleBitpayIpn(context.request, context.env);
}
