import { handleAdminPayRequests } from '../_lib/aiva-pay.js';

export async function onRequest(context) {
  return handleAdminPayRequests(context.request, context.env);
}
