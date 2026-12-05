import { handleCryptoQuote } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handleCryptoQuote(context.request, context.env);
}
