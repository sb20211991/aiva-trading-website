/* Aiva Holidays: flight + hotel packages sold by Trip.com. This returns only a public tracked link copied from the
   Trip.com affiliate portal (TRIPCOM_PACKAGES_AFFILIATE_URL). Without it, no link is returned and the Holidays card
   stays hidden. Aiva never builds, prices or sells a package itself: Trip.com is the seller. Affiliate logins,
   API keys and commercial credentials never enter this response. */
import { json } from '../../_lib/travel.js';

export function packagesUrl(value) {
  if (!value || typeof value !== 'string' || value.length > 4096) return '';
  try {
    const u = new URL(value.trim());
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash ||
        !/(^|\.)trip\.com$/.test(u.hostname) ||
        /(?:secure|login|password|reset|session|token|secret|api.?key|@)/i.test(decodeURIComponent(u.href))) return '';
    return u.href;
  } catch { return ''; }
}

export function onRequestGet({ env }) {
  const affiliate = packagesUrl(env?.TRIPCOM_PACKAGES_AFFILIATE_URL);
  return json({ affiliate, seller: affiliate ? 'Trip.com' : '' }, 200, 300);
}
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
