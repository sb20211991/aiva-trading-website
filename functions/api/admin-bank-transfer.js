import { handleAdminBankTransfer } from '../_lib/aiva-pay.js';

/* Merchant dashboard: confirm that a bank transfer has arrived (or has not) — merchant admin key required. */
export async function onRequest(context) {
  return handleAdminBankTransfer(context.request, context.env);
}
