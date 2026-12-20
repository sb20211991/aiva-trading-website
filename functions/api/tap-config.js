import { handleTapConfig } from '../_lib/tap-to-pay.js';

export async function onRequest(context) {
  return handleTapConfig(context.request, context.env);
}
