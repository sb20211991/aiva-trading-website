import { handlePayStatus } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handlePayStatus(context.request, context.env);
}
