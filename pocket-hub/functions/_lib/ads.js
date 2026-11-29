/* Aiva advertising configuration, read from Pages variables so ads can be switched on, tested and switched off
   without a code change. Nothing here serves an ad: it only tells the app whether it may, and with which IDs.

   AIVA_ADS_ENABLED   "true" to allow ads at all. Anything else keeps every ad slot off (the default).
   ADSENSE_CLIENT     The AdSense publisher client ID shown in AdSense, e.g. ca-pub-1234567890123456.
   ADSENSE_SLOTS      Ad unit IDs per app section, e.g. "home=1234567890,trade=2345678901,finance=3456789012".
                      Only home, trade, calculator and finance can carry ads. Translation, voice, Aiva Search
                      bookings, payments, Emergency, Settings and the website page never do, whatever is set here.
   AIVA_ADS_TEST      Test ads (data-adtest="on") unless this is exactly "false". Test ads never earn and never
                      count as real traffic, so they are the default everywhere.
   AIVA_ADS_MAX_PER_SESSION, AIVA_ADS_MAX_PER_DAY, AIVA_ADS_MIN_GAP_SECONDS   Frequency limits (defaults 3, 12, 45).

   Real (non-test) ads are only ever allowed on the production host app.aivatrading.uk, so a preview deployment can
   never generate real impressions. */
export const AD_PANELS = ['home', 'trade', 'calculator', 'finance'];
export const PRODUCTION_HOST = 'app.aivatrading.uk';
const CLIENT_RE = /^ca-pub-\d{16}$/;
const SLOT_RE = /^\d{6,14}$/;

const int = (v, def, min, max) => {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

export function parseSlots(raw) {
  const slots = {};
  for (const part of String(raw || '').split(/[,;\s]+/)) {
    const [panel, id] = part.split('=').map((s) => (s || '').trim());
    if (AD_PANELS.includes(panel) && SLOT_RE.test(id || '')) slots[panel] = id;
  }
  return slots;
}

export function adsConfig(env = {}, hostname = '') {
  const limits = {
    maxPerSession: int(env.AIVA_ADS_MAX_PER_SESSION, 3, 0, 10),
    maxPerDay: int(env.AIVA_ADS_MAX_PER_DAY, 12, 0, 50),
    minGapMs: int(env.AIVA_ADS_MIN_GAP_SECONDS, 45, 10, 3600) * 1000
  };
  const off = (reason) => ({ enabled: false, reason, limits });
  if (String(env.AIVA_ADS_ENABLED || '').toLowerCase() !== 'true') return off('disabled');
  const client = String(env.ADSENSE_CLIENT || '').trim();
  if (!CLIENT_RE.test(client)) return off('missing-client');
  const slots = parseSlots(env.ADSENSE_SLOTS);
  if (!Object.keys(slots).length) return off('missing-slots');
  const live = String(env.AIVA_ADS_TEST || '') === 'false' && hostname === PRODUCTION_HOST;
  return { enabled: true, client, slots, test: !live, limits };
}
