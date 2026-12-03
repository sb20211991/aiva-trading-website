import { handleAdminPaySetup } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handleAdminPaySetup(context.request, context.env);
}
