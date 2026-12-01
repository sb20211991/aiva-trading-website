/* Aiva eSIM API: /api/esim/{status|countries|packages|checkout|order|usage|topups|webhook|admin}. See functions/_lib/esim.js. */
import { esimHandler } from '../../_lib/esim.js';
export const onRequest = ({ request, env }) => esimHandler(request, env || {});
