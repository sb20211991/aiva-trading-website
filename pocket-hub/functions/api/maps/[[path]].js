/* Aiva Maps API: GET /api/maps/{search|reverse|route}. See functions/_lib/maps.js. */
import { mapsHandler } from '../../_lib/maps.js';
import { json } from '../../_lib/emergency.js';
export const onRequestGet = ({ request, env }) => mapsHandler(request, env || {});
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
