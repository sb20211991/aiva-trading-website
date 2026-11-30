/* Aiva Weather on aivatrading.uk: the same weather service as the Aiva app (app.aivatrading.uk).
   The library is maintained once, in pocket-hub/functions/_lib/weather.js (with its helper emergency.js), and
   scripts/build-pages-assets.mjs copies it to functions/_lib/aiva-weather/ in the upload directory. Deploy from
   .pages-output only (as the README says); this import does not resolve from the repository root.
   Optional Pages secrets on the aiva-trading project: OPEN_METEO_API_KEY, WEATHERAPI_KEY. */
import { weatherHandler } from '../../_lib/aiva-weather/weather.js';

export const onRequestGet = ({ request, env }) => weatherHandler(request, env || {});
export const onRequest = () => new Response(JSON.stringify({ error: 'Method not allowed' }), {
  status: 405, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});
