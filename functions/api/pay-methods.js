import { handlePayMethods } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handlePayMethods(context.request, context.env);
}
