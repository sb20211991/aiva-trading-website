/* GET /api/finance/crypto-status -> CoinGecko connection check: keyConfigured, plan, connected, currencies, rateLimit. Never the key. */
import { cryptoStatusHandler } from '../../_lib/finance.js';
export const onRequestGet = ({ request, env }) => cryptoStatusHandler(request, fetch, true, env || {});
