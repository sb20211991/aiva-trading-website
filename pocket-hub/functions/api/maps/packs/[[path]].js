/* Aiva Maps region packs: GET /api/maps/packs and GET|HEAD /api/maps/packs/f/<file>. See functions/_lib/map-packs.js. */
import { packsHandler } from '../../../_lib/map-packs.js';
export const onRequest = ({ request, env }) => packsHandler(request, env || {});
