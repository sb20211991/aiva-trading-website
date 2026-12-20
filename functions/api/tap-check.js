import { unlocked } from '../_lib/tap-session.js';
import { handleTapCheck } from '../_lib/tap-to-pay.js';

export async function onRequest(context) {
  if (!await unlocked(context.request, context.env)) return Response.json({error:'Locked'}, {status:401, headers:{'Cache-Control':'no-store'}});
  return handleTapCheck(context.request, context.env);
}
