/* Aiva Holidays: package holidays worldwide, sold by the holiday companies themselves. Aiva never builds, prices or
   sells a package: the seller takes the booking and payment and gives the package and its ATOL protection.
   Travellers always get each seller's ordinary public holiday search, with no "Ad" label. This endpoint only adds
   public tracked links copied from an approved affiliate programme, one optional variable per seller (for example
   TRIPCOM_PACKAGES_AFFILIATE_URL). A tracked link must point at the seller's own site, or be an Awin tracking link
   (www.awin1.com/cread.php) whose destination is the seller's site. Affiliate logins, API keys and commercial
   credentials never enter this response. */
import { json } from '../../_lib/travel.js';

/* Each seller, the variable that can hold its tracked link, and the site that link must lead to. */
export const SELLERS = {
  tripcom: { env: 'TRIPCOM_PACKAGES_AFFILIATE_URL', host: /(^|\.)trip\.com$/ },
  expedia: { env: 'EXPEDIA_HOLIDAYS_AFFILIATE_URL', host: /(^|\.)expedia\.(co\.uk|com)$/ },
  jet2: { env: 'JET2HOLIDAYS_AFFILIATE_URL', host: /(^|\.)jet2holidays\.com$/ },
  easyjet: { env: 'EASYJET_HOLIDAYS_AFFILIATE_URL', host: /(^|\.)easyjet\.com$/ },
  lastminute: { env: 'LASTMINUTE_HOLIDAYS_AFFILIATE_URL', host: /(^|\.)lastminute\.com$/ },
  tui: { env: 'TUI_HOLIDAYS_AFFILIATE_URL', host: /(^|\.)tui\.co\.uk$/ },
  ba: { env: 'BA_HOLIDAYS_AFFILIATE_URL', host: /(^|\.)britishairways\.com$/ },
  kuoni: { env: 'KUONI_HOLIDAYS_AFFILIATE_URL', host: /(^|\.)kuoni\.co\.uk$/ }
};

const UNSAFE = /(?:secure|login|password|reset|session|token|secret|api.?key|@)/i;

function parse(value) {
  if (!value || typeof value !== 'string' || value.length > 4096) return null;
  try {
    const u = new URL(value.trim());
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash ||
        UNSAFE.test(decodeURIComponent(u.href))) return null;
    return u;
  } catch { return null; }
}

/* A tracked link for one seller, or '' when it is not safe to serve. */
export function affiliateUrl(value, host) {
  const u = parse(value);
  if (!u || !(host instanceof RegExp)) return '';
  if (host.test(u.hostname)) return u.href;
  if (u.hostname !== 'www.awin1.com' || u.pathname !== '/cread.php') return '';
  const p = u.searchParams;
  if (!/^\d{1,10}$/.test(p.get('awinmid') || '') || !/^\d{1,10}$/.test(p.get('awinaffid') || '')) return '';
  if (p.has('ued')) {
    const target = parse(p.get('ued'));
    if (!target || !host.test(target.hostname)) return '';
  }
  return u.href;
}

export const packagesUrl = (value) => affiliateUrl(value, SELLERS.tripcom.host);

export function onRequestGet({ env }) {
  const links = {};
  for (const [key, seller] of Object.entries(SELLERS)) {
    const url = affiliateUrl(env?.[seller.env], seller.host);
    if (url) links[key] = url;
  }
  const affiliate = links.tripcom || '';
  return json({ affiliate, seller: affiliate ? 'Trip.com' : '', links }, 200, 300);
}
export const onRequest = () => json({ error: 'Method not allowed' }, 405);
