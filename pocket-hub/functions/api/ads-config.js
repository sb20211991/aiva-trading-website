/* GET /api/ads-config -> {enabled, client, slots, test, limits} for the app's ad slots (see _lib/ads.js).
   Holds only public IDs; no user data is read or returned. */
import { adsConfig } from '../_lib/ads.js';

export function onRequestGet({ request, env = {} }) {
  const body = adsConfig(env, new URL(request.url).hostname);
  return new Response(JSON.stringify(body), {
    /* Never cached: open apps re-check this every couple of minutes, so switching ads off takes effect quickly. */
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

export function onRequest() {
  return new Response(JSON.stringify({ error: 'Method not allowed' }), {
    status: 405, headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}
