/* /esim and /esim/{country}: indexable eSIM pages. */
import { esimPage } from '../_lib/seo.js';
export const onRequestGet = ({ request, env }) => esimPage(request, env || {});
