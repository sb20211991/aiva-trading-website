/* Aiva ads: configuration, placement rules, frequency limits and protection of translation, voice, bookings and
   Emergency. Offline: no ad network is contacted. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { adsConfig, parseSlots, AD_PANELS } from '../functions/_lib/ads.js';
import { onRequestGet } from '../functions/api/ads-config.js';

const pub = (f) => new URL('../public/' + f, import.meta.url);
const CLIENT = 'ca-pub-1234567890123456';
const LIVE_ENV = { AIVA_ADS_ENABLED: 'true', ADSENSE_CLIENT: CLIENT, ADSENSE_SLOTS: 'home=1111111111,finance=2222222222', AIVA_ADS_TEST: 'false' };

// ---- Server configuration: off by default, test by default, live only on the production host.
{
  assert.equal(adsConfig({}).enabled, false);
  assert.equal(adsConfig({ AIVA_ADS_ENABLED: 'true' }).reason, 'missing-client');
  assert.equal(adsConfig({ AIVA_ADS_ENABLED: 'true', ADSENSE_CLIENT: 'pub-123' }).reason, 'missing-client');
  assert.equal(adsConfig({ AIVA_ADS_ENABLED: 'true', ADSENSE_CLIENT: CLIENT }).reason, 'missing-slots');
  const prod = adsConfig(LIVE_ENV, 'app.aivatrading.uk');
  assert.equal(prod.enabled, true); assert.equal(prod.test, false);
  assert.deepEqual(prod.slots, { home: '1111111111', finance: '2222222222' });
  assert.equal(adsConfig(LIVE_ENV, 'abc.aiva-pocket-hub.pages.dev').test, true, 'previews never serve live ads');
  assert.equal(adsConfig({ ...LIVE_ENV, AIVA_ADS_TEST: '' }, 'app.aivatrading.uk').test, true, 'test unless explicitly false');
  // Protected sections can never be given a slot.
  assert.deepEqual(parseSlots('translate=123456789,emergency=123456789,travel=123456789,settings=123456789,home=12'), {});
  assert.deepEqual(AD_PANELS, ['home', 'trade', 'calculator', 'finance']);
  const l = adsConfig({ AIVA_ADS_MAX_PER_SESSION: '99', AIVA_ADS_MIN_GAP_SECONDS: '1' }).limits;
  assert.equal(l.maxPerSession, 10); assert.equal(l.minGapMs, 10000);
  const r = onRequestGet({ request: new Request('https://app.aivatrading.uk/api/ads-config'), env: LIVE_ENV });
  const d = await r.json();
  assert.equal(d.enabled, true); assert.equal(d.client, CLIENT);
  assert.ok(!JSON.stringify(d).includes('ADSENSE'), 'only public IDs are returned');
}

// ---- Client decision rules.
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(readFileSync(pub('aiva-ads.js'), 'utf8'), ctx);
const { decide } = ctx.AivaAds._test;
const config = { enabled: true, slots: { home: '1', trade: '2', calculator: '3', finance: '4' }, limits: { maxPerSession: 3, maxPerDay: 12, minGapMs: 45000 } };
const base = { config, panel: 'home', busy: false, hidden: false, webdriver: false, filled: new Set(), session: 0, day: 0, lastAt: 0, now: 1e12 };
const why = (o) => decide({ ...base, ...o }).reason;
{
  assert.equal(why({}), 'ok');
  for (const p of ['translate', 'travel', 'emergency', 'settings', 'website']) assert.equal(why({ panel: p }), 'protected-panel', p);
  // Even a misconfigured slot on a protected section is refused.
  assert.equal(why({ panel: 'translate', config: { ...config, slots: { translate: '9' } } }), 'protected-panel');
  assert.equal(why({ busy: true }), 'busy');
  assert.equal(why({ hidden: true }), 'hidden');
  assert.equal(why({ webdriver: true }), 'automation');
  assert.equal(why({ config: { enabled: false } }), 'disabled');
  assert.equal(why({ config: null }), 'disabled');
  assert.equal(why({ filled: new Set(['home']) }), 'filled', 'no refresh of a filled slot');
  assert.equal(why({ session: 3 }), 'session-cap');
  assert.equal(why({ day: 12 }), 'daily-cap');
  assert.equal(why({ lastAt: base.now - 10000 }), 'too-soon');
  assert.equal(why({ lastAt: base.now - 46000 }), 'ok');
  assert.equal(why({ config: { ...config, slots: { finance: '4' } } }), 'no-slot');
}
// Busy detection covers translation, speech, Emergency, payments and bookings.
{
  const { BUSY_API } = ctx.AivaAds._test;
  for (const u of ['/api/hub-translate', '/api/hub-tts?lang=ar&text=x', '/api/hub-stt', '/api/emergency/places?x', '/api/pay/checkout',
    '/api/rail/order', '/api/travel/flight-book', '/api/travel/hotel-book']) assert.match(u, BUSY_API, u);
  for (const u of ['/api/finance/fx', '/api/ads-config', '/api/travel/flights']) assert.doesNotMatch(u, BUSY_API, u);
}

// ---- Simulated page: ads stay off with no config, fill once on an allowed panel, never on Translate.
async function page({ cfg, panel, recording = false, webdriver = false }) {
  const added = [], pushes = [];
  const el = (tag) => ({ tag, children: [], dataset: {}, style: {}, attrs: {}, className: '', classList: { add(c) { this.owner.className += ' ' + c; } },
    setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); added.push(c); return c; },
    querySelector() { return null; }, set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html; } });
  const mk = (tag) => { const e = el(tag); e.classList.owner = e; return e; };
  const sections = Object.fromEntries(['home', 'translate', 'trade', 'calculator', 'finance', 'travel', 'emergency', 'settings'].map((id) => [id, Object.assign(mk('section'), { id })]));
  const document = {
    readyState: 'complete', visibilityState: 'visible', head: mk('head'), body: mk('body'),
    createElement: mk, getElementById: (id) => sections[id] || null,
    querySelector: (q) => (q === '.panel.active' ? sections[panel] : q.startsWith('.recording') ? (recording ? {} : null) : q === 'main' ? mk('main') : null),
    querySelectorAll: () => [], addEventListener() {}
  };
  const win = { document, navigator: { webdriver }, localStorage: { getItem: () => null, setItem() {} }, console,
    setInterval() {}, AbortSignal, MutationObserver: class { observe() {} },
    fetch: async (u) => { assert.equal(u, '/api/ads-config'); return new Response(JSON.stringify(cfg)); } };
  win.adsbygoogle = { push: (x) => pushes.push(x) };
  const c = { window: win, Response, JSON, Date, Set, Math, String, Number, URL, encodeURIComponent, AbortSignal };
  vm.createContext(c);
  vm.runInContext(readFileSync(pub('aiva-ads.js'), 'utf8'), c);
  await new Promise((r) => setTimeout(r, 20));
  const scripts = added.filter((n) => n.tag === 'script');
  const ins = added.filter((n) => n.tag === 'ins');
  return { scripts, ins, pushes, stats: win.AivaAds.stats(), sections };
}
{
  const cfg = { enabled: true, client: CLIENT, slots: { home: '1111111111', finance: '2222222222' }, test: true, limits: config.limits };
  const off = await page({ cfg: { enabled: false }, panel: 'home' });
  assert.equal(off.scripts.length, 0); assert.equal(off.ins.length, 0);
  const home = await page({ cfg, panel: 'home' });
  assert.equal(home.scripts.length, 1, 'AdSense loads only when an ad is due');
  assert.match(home.scripts[0].src, /adsbygoogle\.js\?client=ca-pub-1234567890123456$/);
  assert.equal(home.ins.length, 1); assert.equal(home.ins[0].attrs['data-adtest'], 'on'); assert.equal(home.pushes.length, 1);
  assert.equal(home.ins[0].attrs['data-ad-slot'], '1111111111');
  const tr = await page({ cfg, panel: 'translate' });
  assert.equal(tr.scripts.length, 0, 'the translation screen never loads the ad script'); assert.equal(tr.ins.length, 0);
  const em = await page({ cfg, panel: 'emergency' });
  assert.equal(em.scripts.length, 0); assert.equal(em.ins.length, 0);
  const rec = await page({ cfg, panel: 'home', recording: true });
  assert.equal(rec.ins.length, 0, 'no ad while the microphone records');
  const bot = await page({ cfg, panel: 'home', webdriver: true });
  assert.equal(bot.ins.length, 0, 'automation never generates impressions');
  const live = await page({ cfg: { ...cfg, test: false }, panel: 'finance' });
  assert.equal(live.ins[0].attrs['data-adtest'], undefined);
}

// ---- Wiring: loaded first, cached offline, voice engine reports busy, no ad code anywhere else.
{
  const html = readFileSync(pub('index.html'), 'utf8'), sw = readFileSync(pub('service-worker.js'), 'utf8');
  assert.ok(html.indexOf('src="aiva-ads.js"') > 0 && html.indexOf('src="aiva-ads.js"') < html.indexOf('src="app.js"'));
  assert.match(sw, /'\.\/aiva-ads\.js'/);
  assert.doesNotMatch(html, /adsbygoogle|googlesyndication/, 'no hard-coded ad tag in the page');
  assert.doesNotMatch(readFileSync(pub('app.js'), 'utf8'), /adsbygoogle/);
}
// ---- Review fixes: consent on request, kill switch for open sessions, Read aloud playback counts as busy.
{
  const js = readFileSync(pub('aiva-ads.js'), 'utf8');
  const r = onRequestGet({ request: new Request('https://app.aivatrading.uk/api/ads-config'), env: {} });
  assert.equal(r.headers.get('Cache-Control'), 'no-store', 'the off switch must not be held in any cache');
  assert.match(js, /CONSENT_API_READY/, 'consent opens when Google reports its consent API is ready');
  assert.match(js, /showRevocationMessage/);
  assert.match(js, /CONFIG_POLL = 2 \* 60000, CONFIG_TTL = 5 \* 60000/, 'config re-checked every 2 min; no new ads after 5 min unverified');
  assert.match(js, /removeAll\(\)/, 'turning ads off removes ads already shown');
  assert.match(js, /HTMLMediaElement/, 'audio playback (Read aloud) is observed');
  assert.match(js, /speechSynthesis/, 'device speech is observed');
  assert.doesNotMatch(readFileSync(pub('aiva-voice.js'), 'utf8'), /AivaAds|aiva-ads/, 'the voice engine is not changed by ads');
}
{
  const js = readFileSync(pub('aiva-ads.js'), 'utf8');
  assert.match(js, /if \(!st\.client\) return;/, 'privacy choices stay available after ads are switched off');
}
console.log('ads-test: ok');
