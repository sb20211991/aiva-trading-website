/* Aiva Weather on aivatrading.uk: the same weather service as the Aiva app (app.aivatrading.uk).
   The library is maintained once, in pocket-hub/functions/_lib/weather.js; Wrangler bundles this route from the
   repository's functions/ directory, so the shared file is imported directly from there.
   Optional Pages secrets on the aiva-trading project: OPEN_METEO_API_KEY, WEATHERAPI_KEY. */
import { weatherHandler } from '../../../pocket-hub/functions/_lib/weather.js';

export const onRequestGet = ({ request, env }) => weatherHandler(request, env || {});
export const onRequest = () => new Response(JSON.stringify({ error: 'Method not allowed' }), {
  status: 405, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});
