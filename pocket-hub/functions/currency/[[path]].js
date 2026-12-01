/* /currency and /currency/{code}: indexable exchange-rate pages. */
import { currencyPage } from '../_lib/seo.js';
export const onRequestGet = ({ request, env }) => currencyPage(request, env || {});
