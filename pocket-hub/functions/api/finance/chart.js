/* GET /api/finance/chart?kind=crypto&id=bitcoin&currency=GBP&range=1h|1d|7d|30d|1y  or  ?kind=fx&base=GBP&quote=USD&range=7d|30d|1y */
import { chartHandler } from '../../_lib/finance.js';
export const onRequestGet = ({ request, env }) => chartHandler(request, fetch, true, env || {});
