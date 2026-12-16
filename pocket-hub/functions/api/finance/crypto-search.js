/* GET /api/finance/crypto-search?q=pepe&currency=GBP -> {query, currency, coins:[{id,symbol,name,rank,image,price,change24h,...}], source} */
import { cryptoSearchHandler } from '../../_lib/finance.js';
export const onRequestGet = ({ request, env }) => cryptoSearchHandler(request, fetch, true, env || {});
