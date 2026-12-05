/* Aiva Weather API: GET /api/weather/{forecast|observations|alerts|air|search|place|layers|storms|stations|grid}
   See functions/_lib/weather.js. Provider keys (OPEN_METEO_API_KEY, WEATHERAPI_KEY) are Pages secrets, read here only. */
import { weatherHandler } from '../../_lib/weather.js';
import { json } from '../../_lib/emergency.js';
export const onRequestGet = ({ request, env }) => weatherHandler(request, env || {});
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
