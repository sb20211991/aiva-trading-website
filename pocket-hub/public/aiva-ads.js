'use strict';
/* Aiva ads: optional, consent-aware Google AdSense slots that keep Aiva free without getting in the way.

   Rules this file enforces, whatever the server configuration says:
   - Off unless /api/ads-config says enabled. Test ads unless the server allows live ads on app.aivatrading.uk.
   - Ads appear only at the bottom of Home, Trade, Calculator and Finance. Translation, voice, Aiva Search bookings,
     payments, Emergency, Settings and the website page never show an ad, so nothing ad-related sits next to private
     conversations, recordings or translated text.
   - While the microphone records, a translation or voice request runs, or a booking or payment is in progress,
     no ad is requested and slots already shown are hidden.
   - The AdSense script is not loaded at all until the first ad is actually due, and never on the translation screen.
   - Each slot is filled once per page view (no refresh), only when it scrolls into view, and within session, daily and
     minimum-gap limits. No interstitials, pop-ups, anchors or rewarded ads. Ads are labelled "Advertisement".
   - Never filled under browser automation (navigator.webdriver) and never in a hidden tab, so Aiva's own tests and
     background tabs cannot create invalid traffic. Aiva never clicks, refreshes or incentivises ads.
   - Consent in the UK, EEA and Switzerland is collected by Google's certified CMP (AdSense > Privacy & messaging),
     which runs inside the AdSense script. Settings gets a "Privacy and ad choices" button to reopen it. */
(function (root) {
  const doc = root.document;
  const ALLOWED = ['home', 'trade', 'calculator', 'finance'];
  // Requests that mean the person is busy with something ads must never interrupt.
  const BUSY_API = /\/api\/(hub-translate|hub-tts|hub-stt|emergency\/|pay\/|rail\/order|travel\/(flight-book|hotel-book))/;
  const STORE = 'aiva-ads-v1';

  /* Pure decision: may a new ad be requested for this panel now? Returns {ok, reason}. */
  function decide(s) {
    const c = s.config;
    if (!c || !c.enabled) return { ok: false, reason: 'disabled' };
    if (s.webdriver) return { ok: false, reason: 'automation' };
    if (!ALLOWED.includes(s.panel)) return { ok: false, reason: 'protected-panel' };
    if (!c.slots || !c.slots[s.panel]) return { ok: false, reason: 'no-slot' };
    if (s.busy) return { ok: false, reason: 'busy' };
    if (s.hidden) return { ok: false, reason: 'hidden' };
    if (s.filled && s.filled.has(s.panel)) return { ok: false, reason: 'filled' };
    const l = c.limits || {};
    if (s.session >= (l.maxPerSession ?? 3)) return { ok: false, reason: 'session-cap' };
    if (s.day >= (l.maxPerDay ?? 12)) return { ok: false, reason: 'daily-cap' };
    if (s.lastAt && s.now - s.lastAt < (l.minGapMs ?? 45000)) return { ok: false, reason: 'too-soon' };
    return { ok: true, reason: 'ok' };
  }

  const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
  if (!doc) { root.AivaAds = { _test: { decide, dayKey, ALLOWED, BUSY_API } }; return; }

  /* Kill switch: the configuration is re-checked while the app is open. New ads are only requested while the last
     successful check is recent (CONFIG_TTL); when the owner turns ads off, open sessions remove their ads within
     about CONFIG_POLL. */
  const CONFIG_POLL = 2 * 60000, CONFIG_TTL = 5 * 60000, VOICE_GRACE = 3000;
  const st = { config: null, configAt: 0, configChecking: null, filled: new Set(), session: 0, lastAt: 0, inflight: 0, scriptLoaded: false,
    seen: new Set(), media: new Set(), voiceAt: 0, voicePoll: null, client: '' };
  const readDay = () => { try { const d = JSON.parse(root.localStorage.getItem(STORE) || '{}'); return d.day === dayKey(Date.now()) ? d.n || 0 : 0; } catch { return 0; } };
  const bumpDay = () => { try { root.localStorage.setItem(STORE, JSON.stringify({ day: dayKey(Date.now()), n: readDay() + 1 })); } catch {} };

  // Count in-flight translation, voice, booking and payment requests without changing them.
  if (typeof root.fetch === 'function') {
    const orig = root.fetch.bind(root);
    root.fetch = function (input, init) {
      let url = '';
      try { url = typeof input === 'string' ? input : input && input.url || String(input); } catch {}
      if (!BUSY_API.test(url)) return orig(input, init);
      st.inflight++; update();
      const done = () => { st.inflight = Math.max(0, st.inflight - 1); update(); };
      const p = orig(input, init);
      p.then(done, done);
      return p;
    };
  }

  /* Read aloud (Languages) plays through an off-screen Audio element or the device's speech engine and can keep
     playing after the person leaves Languages. Both are observed here without changing the voice engine: from the
     moment play() is called (including loading) until playback ends, plus a short grace between chunks. */
  const markVoice = () => { st.voiceAt = Date.now(); };
  const media = root.HTMLMediaElement && root.HTMLMediaElement.prototype;
  if (media && typeof media.play === 'function') {
    const origPlay = media.play;
    media.play = function () {
      const m = this, EVS = ['pause', 'ended', 'error', 'emptied', 'abort'];
      const off = () => { if (!st.media.delete(m)) return; markVoice(); for (const ev of EVS) m.removeEventListener(ev, off); root.setTimeout(update, VOICE_GRACE + 50); };
      if (!st.media.has(m)) { st.media.add(m); for (const ev of EVS) m.addEventListener(ev, off); }
      markVoice(); update();
      const r = origPlay.apply(m, arguments);
      /* A refused play() (autoplay blocked, bad source) fires no pause event: release it here. */
      if (r && typeof r.then === 'function') r.then(null, off);
      return r;
    };
  }
  const synthBusy = () => { const sy = root.speechSynthesis; return !!(sy && (sy.speaking || sy.pending)); };
  if (root.speechSynthesis && typeof root.speechSynthesis.speak === 'function') {
    const sy = root.speechSynthesis, origSpeak = sy.speak.bind(sy);
    sy.speak = function (u) {
      markVoice(); update();
      /* Device speech has no global "finished" event: poll while it is speaking so ads come back afterwards. */
      if (!st.voicePoll) st.voicePoll = root.setInterval(() => { if (synthBusy()) markVoice(); else if (Date.now() - st.voiceAt > VOICE_GRACE) { root.clearInterval(st.voicePoll); st.voicePoll = null; update(); } }, 1000);
      return origSpeak(u);
    };
  }
  const voiceBusy = () => {
    /* Playing, or still loading shortly after play() was called. */
    for (const m of st.media) if (!m.paused || (m.readyState < 3 && Date.now() - st.voiceAt < 20000)) return true;
    if (synthBusy()) { markVoice(); return true; }
    return Date.now() - st.voiceAt < VOICE_GRACE;
  };

  const activePanel = () => (doc.querySelector('.panel.active') || {}).id || '';
  function busy() {
    if (st.inflight > 0 || voiceBusy()) return true;
    return !!doc.querySelector('.recording,[aria-pressed="true"].mic-start');
  }
  const fresh = () => !!(st.config && st.config.enabled && Date.now() - st.configAt < CONFIG_TTL);
  const state = (panel) => ({ config: fresh() ? st.config : null, panel, busy: busy(), hidden: doc.visibilityState === 'hidden',
    webdriver: !!(root.navigator && root.navigator.webdriver), filled: st.filled, session: st.session, day: readDay(),
    lastAt: st.lastAt, now: Date.now() });

  /* Google's consent API queue: created before the ad script so the CMP's ready signal is never missed. */
  const fcQueue = () => { root.googlefc = root.googlefc || {}; root.googlefc.callbackQueue = root.googlefc.callbackQueue || []; return root.googlefc.callbackQueue; };
  function loadScript() {
    if (st.scriptLoaded) return;
    fcQueue();
    st.scriptLoaded = true;
    const s = doc.createElement('script');
    s.async = true; s.crossOrigin = 'anonymous';
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(st.client);
    doc.head.appendChild(s);
  }

  function slotFor(panel) {
    const section = doc.getElementById(panel);
    if (!section) return null;
    let box = section.querySelector(':scope > .aiva-ad');
    if (box) return box;
    box = doc.createElement('aside');
    box.className = 'aiva-ad'; box.dataset.panel = panel; box.setAttribute('aria-label', 'Advertisement');
    box.innerHTML = '<div class="aiva-ad-label">Advertisement</div>';
    section.appendChild(box);
    if (io) io.observe(box);
    return box;
  }

  function fill(panel, box) {
    if (!decide(state(panel)).ok) return;
    loadScript();
    const ins = doc.createElement('ins');
    ins.className = 'adsbygoogle'; ins.style.display = 'block';
    ins.setAttribute('data-ad-client', st.config.client);
    ins.setAttribute('data-ad-slot', st.config.slots[panel]);
    ins.setAttribute('data-ad-format', 'auto');
    ins.setAttribute('data-full-width-responsive', 'true');
    if (st.config.test) ins.setAttribute('data-adtest', 'on');
    box.appendChild(ins); box.classList.add('on');
    st.filled.add(panel); st.session++; st.lastAt = Date.now(); bumpDay();
    try { (root.adsbygoogle = root.adsbygoogle || []).push({}); } catch {}
  }

  const io = typeof root.IntersectionObserver === 'function' ? new root.IntersectionObserver((entries) => {
    for (const e of entries) {
      const panel = e.target.dataset.panel;
      if (e.isIntersecting) st.seen.add(panel); else st.seen.delete(panel);
      if (e.isIntersecting && panel === activePanel()) fill(panel, e.target);
    }
  }, { threshold: 0.5 }) : null;

  function removeAll() {
    for (const box of doc.querySelectorAll('.aiva-ad')) { if (io) io.unobserve(box); box.remove(); }
    st.seen.clear();
  }
  function update() {
    if (!st.config || !st.config.enabled) return;
    if (Date.now() - st.configAt > CONFIG_POLL) refreshConfig();
    if (!fresh()) { for (const box of doc.querySelectorAll('.aiva-ad.on')) box.style.visibility = 'hidden'; return; }
    const b = busy();
    for (const box of doc.querySelectorAll('.aiva-ad.on')) box.style.visibility = b ? 'hidden' : '';
    const panel = activePanel();
    if (!ALLOWED.includes(panel) || !st.config.slots[panel]) return;
    const box = slotFor(panel);
    // Without IntersectionObserver the slot is filled only when its panel is open, still within every limit.
    if (box && (!io || st.seen.has(panel))) fill(panel, box);
  }

  function privacyButton() {
    const settings = doc.getElementById('settings');
    if (!settings || settings.querySelector('#aivaAdChoices')) return;
    const card = doc.createElement('div');
    card.className = 'card'; card.style.marginTop = '18px';
    card.innerHTML = '<h3 style="margin-top:0">Privacy and ad choices</h3><p class="helper">Aiva is free and is supported by a small number of labelled ads on Home, Trade, Calculator and Finance. Translation, voice, bookings, payments and Emergency never show ads, and nothing you say or translate is shared with advertisers.</p><div class="actions"><button class="btn ghost" type="button" id="aivaAdChoices">Review ad privacy choices</button></div><p class="mini" id="aivaAdChoicesMsg" hidden></p>';
    settings.appendChild(card);
    const btn = card.querySelector('#aivaAdChoices'), msg = card.querySelector('#aivaAdChoicesMsg');
    if (!btn || !msg) return;
    /* Opens Google's consent message on request. If the ad script is not loaded yet (no ad shown this visit, daily
       cap reached, Settings opened first) it is loaded here only for consent: no ad slot is requested and no limit
       is charged. The message opens when Google's consent API reports it is ready. */
    btn.onclick = () => {
      /* Works after ads are switched off too: people can still review or withdraw consent given earlier. */
      if (!st.client) return;
      msg.hidden = false; msg.textContent = 'Opening your privacy choices…';
      let opened = false;
      const timer = root.setTimeout(() => { if (!opened) msg.textContent = 'Google\'s privacy message could not be loaded just now (it can be blocked by content blockers). Please try again later.'; }, 12000);
      fcQueue().push({ CONSENT_API_READY: () => {
        const fc = root.googlefc;
        if (fc && typeof fc.showRevocationMessage === 'function') { opened = true; root.clearTimeout(timer); msg.hidden = true; fc.showRevocationMessage(); }
      } });
      loadScript();
    };
  }

  function style() {
    const s = doc.createElement('style');
    s.textContent = '.aiva-ad{margin:26px 0 8px;padding-top:10px;border-top:1px solid var(--line,#e8ebf0);min-height:0}.aiva-ad.on{min-height:120px}.aiva-ad-label{font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--muted,#627089);margin-bottom:6px}.aiva-ad:not(.on) .aiva-ad-label{display:none}';
    doc.head.appendChild(s);
  }

  async function fetchConfig() {
    const AS = root.AbortSignal;
    const res = await root.fetch('/api/ads-config', { cache: 'no-store', signal: AS && AS.timeout ? AS.timeout(8000) : undefined });
    if (!res.ok) throw new Error('ads-config ' + res.status);
    return res.json();
  }
  /* Re-check the owner's switch. Turned off: every ad is removed now. Unreachable: no new ads once CONFIG_TTL passes. */
  function refreshConfig() {
    if (st.configChecking) return st.configChecking;
    st.configChecking = fetchConfig().then((c) => {
      if (!c || !c.enabled) { st.config = c || { enabled: false }; st.configAt = Date.now(); removeAll(); return; }
      st.config = c; st.configAt = Date.now(); if (c.client) st.client = c.client; update();
    }, () => {}).finally(() => { st.configChecking = null; });
    return st.configChecking;
  }

  async function start() {
    try { st.config = await fetchConfig(); st.configAt = Date.now(); st.client = (st.config && st.config.client) || ''; } catch { st.config = null; }
    if (!st.config || !st.config.enabled) return;
    style(); privacyButton();
    const main = doc.querySelector('main') || doc.body;
    new root.MutationObserver(update).observe(main, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-pressed'] });
    doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') refreshConfig(); update(); });
    root.setInterval(() => { if (doc.visibilityState !== 'hidden') refreshConfig(); }, CONFIG_POLL);
    // Re-checks slots waiting on the minimum gap; does nothing when every slot is filled or capped.
    root.setInterval(update, 15000);
    update();
  }

  root.AivaAds = { stats: () => ({ enabled: !!(st.config && st.config.enabled), test: !!(st.config && st.config.test),
    filled: [...st.filled], session: st.session, today: readDay(), busy: busy(), panel: activePanel() }),
    _test: { decide, dayKey, ALLOWED, BUSY_API } };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);
