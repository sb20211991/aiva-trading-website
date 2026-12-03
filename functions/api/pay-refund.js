import { handlePayRefund } from '../_lib/aiva-pay.js';
import { handleCreateRefund } from '../_lib/commerce.js';

export async function onRequest(context) {
  return handlePayRefund(context.request, context.env, handleCreateRefund);
}
