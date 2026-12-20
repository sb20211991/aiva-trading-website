import { handleTapCheck } from '../_lib/tap-to-pay.js';

export async function onRequest(context) {
  return handleTapCheck(context.request, context.env);
}
