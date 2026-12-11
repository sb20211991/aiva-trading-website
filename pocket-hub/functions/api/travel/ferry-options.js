/* Only public destinations copied from the Direct Ferries affiliate portal.
   The booking API and commercial credentials never enter this response. */
import { json } from '../../_lib/travel.js';

function bookingUrl(value) {
  if (!value || value.length > 4096) return '';
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash ||
        !/(^|\.)directferries\.(com|co\.uk)$/.test(u.hostname) ||
        /(?:secure|login|password|reset|session|token|secret|api.?key|@)/i.test(decodeURIComponent(u.href))) return '';
    return u.href;
  } catch { return ''; }
}

export function onRequestGet({ env }) {
  return json({
    affiliate: bookingUrl(env?.DIRECT_FERRIES_AFFILIATE_URL),
    widget: bookingUrl(env?.DIRECT_FERRIES_WIDGET_URL)
  }, 200, 300);
}
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
