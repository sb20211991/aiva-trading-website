/* GET /api/finance/fxchange?base=GBP -> {base, from, to, change:{USD:0.12,...}, source}: ECB day-on-day change. */
import { fxChangeHandler } from '../../_lib/finance.js';
export const onRequestGet = ({ request }) => fxChangeHandler(request);
