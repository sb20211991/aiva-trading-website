/* Aiva AI — in-app assistant for the Aiva Super App (app.aivatrading.uk).
   Small floating button in the corner + chat panel. Replies stream from this app's own /api/aiva-ai. The conversation
   lives only in this tab (sessionStorage) and is cleared with "New chat" or when the tab closes. Links like [Aiva Maps](#maps)
   open that app section. */
(function () {
  'use strict';
  if (window.AivaAI || !window.fetch || !window.ReadableStream) return;
  var API = '/api/aiva-ai';
  var ICON_MIC = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var ICON_SPEAK = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var STORE = 'aiva-app-ai-chat-v1';
  var TEAM_EMAIL = 'Aivatradingltd2026@gmail.com';
  var WELCOME = "Hello, I'm **Aiva AI**, your assistant in the Aiva app. Ask me anything: how to book flights and hotels, translate, use offline maps, get an eSIM, check weather or currencies, or stay safe abroad. I reply in your language.";
  var CHIPS = ['What can this app do?', 'How do I book a flight or hotel?', 'How do I download offline maps?', 'Which eSIM should I get for travel?'];
  var SECTIONS = ['home', 'translate', 'trade', 'calculator', 'travel', 'weather', 'maps', 'esim', 'finance', 'emergency', 'website', 'settings'];
  var ICON = {
    spark: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" fill="currentColor"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z" fill="currentColor" opacity=".7"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M4 7l8 6 8-6" stroke="currentColor" stroke-width="1.8"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12l16-8-6 16-2.5-6.5L4 12z" fill="currentColor"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>',
    size: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    min: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 12h12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" stroke="currentColor" stroke-width="1.8"/></svg>',
    again: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  var PREFS = 'aiva-app-ai-view-v1';
  var SIZES = { s: 'Small', m: 'Medium', l: 'Large', full: 'Full screen' };
  var ZOOMS = [0.9, 1, 1.15, 1.3, 1.5];
  var view = loadView();
  function loadView() {
    var v = { size: 's', zoom: 1, w: 0, h: 0, mh: 0 };
    try { var o = JSON.parse(localStorage.getItem(PREFS) || '{}'); for (var k in v) if (o[k] != null) v[k] = o[k]; } catch (e) {}
    if (!SIZES[v.size] && v.size !== 'custom') v.size = 's';
    if (ZOOMS.indexOf(v.zoom) < 0) v.zoom = 1;
    return v;
  }
  function saveView() { try { localStorage.setItem(PREFS, JSON.stringify(view)); } catch (e) {} }

  var messages = load();
  var busy = false, controller = null, availabilityCheck = null;

  function load() {
    try { var m = JSON.parse(sessionStorage.getItem(STORE) || '[]'); return Array.isArray(m) ? m.slice(-30) : []; } catch (e) { return []; }
  }
  function save() { try { sessionStorage.setItem(STORE, JSON.stringify(messages.slice(-30))); } catch (e) {} }
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // Small, safe markdown: bold, italics, links (site paths, Companies House, mailto, tel), bullet and numbered lists.
  function safeHref(url) {
    var sec = url.match(/^\/?#([a-z]+)$/);
    if (sec && SECTIONS.indexOf(sec[1]) >= 0) return '#' + sec[1];
    if (/^mailto:[^\s"<>]+$/i.test(url) || /^tel:\+?[\d\s()-]+$/i.test(url)) return url;
    if (/^https:\/\/(?:www\.)?(?:aivatrading\.uk|app\.aivatrading\.uk|find-and-update\.company-information\.service\.gov\.uk)(?:[\/?#][^\s"<>]*)?$/i.test(url)) return url;
    return null;
  }
  function inline(s) {
    s = esc(s);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, text, url) {
      var href = safeHref(url.replace(/&amp;/g, '&'));
      if (!href) return text;
      if (href.charAt(0) === '#') return '<a href="' + esc(href) + '" data-go="' + esc(href.slice(1)) + '" class="aai-go">' + text + '</a>';
      var ext = /^https:/.test(href) && !/^https:\/\/app\.aivatrading\.uk/.test(href);
      return '<a href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + text + '</a>';
    });
    s = s.replace(/([\w.+-]+@[\w-]+\.[\w.-]+\w)(?![^<]*<\/a>)/g, '<a href="mailto:$1">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
    return s;
  }
  function render(md) {
    var out = [], list = null;
    String(md).split(/\n/).forEach(function (line) {
      var b = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/);
      if (b) {
        var type = b[1] ? 'ol' : 'ul';
        if (!list || list.type !== type) { if (list) out.push('</' + list.type + '>'); list = { type: type }; out.push('<' + type + '>'); }
        out.push('<li>' + inline(b[2]) + '</li>');
        return;
      }
      if (list) { out.push('</' + list.type + '>'); list = null; }
      var h = line.replace(/^#{1,6}\s+/, '');
      if (h.trim()) out.push('<p>' + inline(h) + '</p>');
    });
    if (list) out.push('</' + list.type + '>');
    return out.join('');
  }

  // ---------- UI ----------
  var root = el('div', 'aai-root');
  root.setAttribute('data-aiva-ai', '');
  var launch = el('button', 'aai-launch', '<span class="aai-orb">' + ICON.spark + '</span><span class="aai-dot" aria-hidden="true"></span><span class="aai-label">Ask Aiva AI</span>');
  launch.setAttribute('aria-label', 'Open Aiva AI assistant');
  launch.title = 'Ask Aiva AI';
  launch.type = 'button';
  launch.setAttribute('aria-haspopup', 'dialog');
  launch.setAttribute('aria-expanded', 'false');
  var panel = el('section', 'aai-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Aiva AI assistant');
  panel.setAttribute('aria-hidden', 'true');
  panel.innerHTML =
    '<div class="aai-head"><span class="aai-orb">' + ICON.spark + '</span>' +
    '<div class="aai-title"><strong>Aiva AI</strong><span class="aai-status">Checking…</span></div>' +
    '<button type="button" class="aai-icon aai-new" title="New chat" aria-label="Start a new chat">' + ICON.reset + '</button>' +
    '<button type="button" class="aai-icon aai-mail" title="Email our team" aria-label="Email our team">' + ICON.mail + '</button>' +
    '<button type="button" class="aai-icon aai-sizer" title="Window size and text size" aria-label="Change window size and text size" aria-haspopup="true" aria-expanded="false">' + ICON.size + '</button>' +
    '<button type="button" class="aai-icon aai-close" title="Minimise (your chat is kept)" aria-label="Minimise Aiva AI">' + ICON.min + '</button>' +
    '<div class="aai-menu" role="menu" aria-label="Window size">' +
    '<h4>Window size</h4>' +
    Object.keys(SIZES).map(function (k) { return '<button type="button" class="aai-opt" role="menuitemradio" data-size="' + k + '"><i aria-hidden="true"></i>' + SIZES[k] + '</button>'; }).join('') +
    '<h4>Text size</h4><div class="aai-zoom"><button type="button" class="aai-zoom-out" aria-label="Smaller text">A−</button><output aria-live="polite">100%</output><button type="button" class="aai-zoom-in" aria-label="Larger text">A+</button></div>' +
    '</div></div>' +
    '<button type="button" class="aai-grip" aria-label="Resize: drag, or use arrow keys" title="Drag to resize"></button>' +
    '<button type="button" class="aai-bar" aria-label="Drag to resize the chat" title="Drag to resize"></button>' +
    '<div class="aai-log" role="log" aria-live="polite" aria-relevant="additions" translate="no"></div>' +
    '<div class="aai-foot">' +
    '<details class="aai-help"><summary>Device and app help</summary><div class="aai-help-body">' +
    '<p><strong>Microphone</strong> Check for a muted input, allow the microphone in this site’s browser permissions, and choose the correct input in your device settings.</p>' +
    '<button type="button" class="aai-mic-check">Check microphone access</button><p class="aai-mic-result" role="status"></p>' +
    '<p><strong>Stuck or closed tab</strong> Reload the tab. To reopen a closed tab, press Ctrl+Shift+T (Windows/Linux) or Cmd+Shift+T (Mac).</p>' +
    '<p><strong>YouTube won’t load</strong> Try a private window, then check the connection or try another browser.</p>' +
    '<p><strong>Gmail cleanup</strong> Search and review the matches in Gmail. Select the results, choose “Select all conversations that match this search” if offered, then use the Trash button.</p>' +
    '<p><a href="https://mail.google.com/" target="_blank" rel="noopener noreferrer">Open Gmail</a> · ' +
    '<a href="https://www.facebook.com/" target="_blank" rel="noopener noreferrer">Open Facebook</a> · ' +
    '<a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer">Open YouTube</a></p>' +
    '</div></details><form class="aai-form" novalidate>' +
    '<label class="aai-sr" for="aai-input">Message Aiva AI</label>' +
    '<textarea id="aai-input" class="aai-input" rows="1" maxlength="2000" placeholder="Ask anything, in any language…" autocomplete="off"></textarea>' +
    '<button type="button" class="aai-mic" aria-label="Speak your message" title="Speak your message" hidden>' + ICON_MIC + '</button>' +
    '<button type="submit" class="aai-send" aria-label="Send message" disabled>' + ICON.send + '</button></form>' +
    '<p class="aai-note">Aiva AI can make mistakes; check important details. In an emergency call the local emergency number. Never share card or bank details in chat. <a href="https://aivatrading.uk/privacy.html" target="_blank" rel="noopener noreferrer">Privacy</a></p></div>';
  root.appendChild(launch);
  root.appendChild(panel);

  var log = panel.querySelector('.aai-log');
  var form = panel.querySelector('.aai-form');
  var input = panel.querySelector('.aai-input');
  var sendBtn = panel.querySelector('.aai-send');
  var statusEl = panel.querySelector('.aai-status');
  var micCheck = panel.querySelector('.aai-mic-check');
  var micResult = panel.querySelector('.aai-mic-result');
  micCheck.addEventListener('click', async function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      micResult.textContent = 'Microphone access is unavailable here. Open Aiva in a secure browser tab.';
      return;
    }
    micCheck.disabled = true;
    micResult.textContent = 'Waiting for browser permission…';
    try {
      var audio = await navigator.mediaDevices.getUserMedia({ audio: true });
      audio.getTracks().forEach(function (track) { track.stop(); });
      micResult.textContent = 'The browser can open your microphone. Speech recognition may need separate permission.';
    } catch (e) {
      var hints = {
        NotAllowedError: 'Microphone permission was denied. Check browser and system privacy settings.',
        NotFoundError: 'No microphone was found. Connect an input device and try again.',
        NotReadableError: 'The microphone could not start. Close other apps using it and try again.'
      };
      micResult.textContent = hints[e.name] || 'The microphone could not start. Check your input settings and try again.';
    } finally {
      micCheck.disabled = false;
    }
  });

  var topBtn = null;
  // Availability: the green indicator shows only while the AI service has actually answered as available.
  function setAvailability(state) {
    root.classList.toggle('aai-offline', state === 'down');
    root.classList.toggle('aai-ok', state === 'ok');
    statusEl.textContent = state === 'ok' ? 'Online now' : state === 'down' ? 'Chat unavailable · device help available' : 'Checking…';
    if (topBtn) topBtn.classList.toggle('aai-ok', state === 'ok');
  }
  function checkAvailability() {
    if (availabilityCheck) return availabilityCheck;
    availabilityCheck = fetch(API, {
      headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(12000)
    })
      .then(function (r) { return r.ok ? r.json() : { enabled: false }; })
      .then(function (st) { setAvailability(st && st.enabled === true ? 'ok' : 'down'); })
      .catch(function () { setAvailability('down'); })
      .finally(function () { availabilityCheck = null; });
    return availabilityCheck;
  }
  // A visible message instead of a silent failure if the window cannot open.
  function showFailure() {
    var t = document.createElement('div');
    t.className = 'aai-toast'; t.setAttribute('role', 'alert');
    t.innerHTML = 'Aiva AI could not open here. <a href="' + esc(teamLink()) + '">Email our team</a>';
    root.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 9000);
  }
  // Activate on touch release as well as click (some phone browsers drop the click); a short guard stops a double fire.
  function activate(btn, fn) {
    var last = 0;
    function fire(e) {
      var now = Date.now();
      if (now - last < 600) return;
      last = now;
      try { fn(e); } catch (err) { showFailure(); }
    }
    btn.addEventListener('click', fire);
    btn.addEventListener('pointerup', function (e) { if (e.pointerType === 'touch' || e.pointerType === 'pen') fire(e); });
  }

  // ---------- Voice: speak a question (where the browser supports it) and listen to answers ----------
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var micBtn = panel.querySelector('.aai-mic');
  var rec = null, listening = false;
  function speechLang() {
    var l = lang();
    if (l === 'en') return navigator.language && /^en/i.test(navigator.language) ? navigator.language : 'en-GB';
    return { zh: 'zh-CN', yue: 'yue-Hant-HK', ckb: 'ckb-IQ', ku: 'ku-TR', fil: 'fil-PH' }[l] || l;
  }
  function voiceNote(text) { var b = botRow(render(text)); b.parentNode.classList.add('aai-error'); scrollDown(); }
  function setMic(on) {
    listening = on;
    micBtn.classList.toggle('aai-listening', on);
    micBtn.setAttribute('aria-label', on ? 'Stop listening' : 'Speak your message');
    micBtn.setAttribute('aria-pressed', String(on));
  }
  if (SR && micBtn) {
    micBtn.hidden = false;
    micBtn.addEventListener('click', function () {
      if (listening && rec) { try { rec.stop(); } catch (e) {} return; }
      try {
        rec = new SR();
        rec.lang = speechLang(); rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
        var base = input.value ? input.value.replace(/\s+$/, '') + ' ' : '';
        rec.onresult = function (e) {
          var t = '';
          for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
          input.value = base + t; grow(); sendBtn.disabled = busy ? false : !input.value.trim();
        };
        rec.onerror = function (e) {
          setMic(false);
          if (e.error === 'not-allowed' || e.error === 'service-not-allowed') voiceNote('The microphone is blocked for this site. Allow it in your browser settings, or type your question.');
          else if (e.error === 'language-not-supported') voiceNote('Voice input is not available in this language on your device. Please type your question.');
          else if (e.error !== 'aborted' && e.error !== 'no-speech') voiceNote('Voice input did not work just now. Please type your question.');
        };
        rec.onend = function () { setMic(false); input.focus(); };
        rec.start(); setMic(true);
      } catch (err) { setMic(false); voiceNote('Voice input is not available on this device. Please type your question.'); }
    });
  }
  function plain(t) { return String(t).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim(); }
  function stopSpeaking() { try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {} var on = log.querySelectorAll('.aai-speak.aai-on'); for (var i = 0; i < on.length; i++) { on[i].classList.remove('aai-on'); on[i].lastChild.textContent = 'Listen'; } }
  function speak(text, btn) {
    if (btn.classList.contains('aai-on')) { stopSpeaking(); return; }
    stopSpeaking();
    try {
      var u = new SpeechSynthesisUtterance(plain(text));
      u.lang = speechLang();
      u.onend = u.onerror = function () { btn.classList.remove('aai-on'); btn.lastChild.textContent = 'Listen'; };
      btn.classList.add('aai-on'); btn.lastChild.textContent = 'Stop';
      window.speechSynthesis.speak(u);
    } catch (e) { btn.classList.remove('aai-on'); }
  }

  function scrollDown() { log.scrollTop = log.scrollHeight; }
  function botRow(html, extraCls) {
    var row = el('div', 'aai-msg aai-bot' + (extraCls ? ' ' + extraCls : ''));
    row.appendChild(el('span', 'aai-mini', ICON.spark));
    var bubble = el('div', 'aai-bubble', html);
    row.appendChild(bubble);
    log.appendChild(row);
    return bubble;
  }
  function userRow(text) {
    var row = el('div', 'aai-msg aai-user');
    var bubble = el('div', 'aai-bubble');
    bubble.textContent = text;
    row.appendChild(bubble);
    log.appendChild(row);
  }
  function actionsRow(text, canRegenerate) {
    var row = el('div', 'aai-actions');
    var copy = el('button', '', ICON.copy + '<span>Copy</span>');
    copy.type = 'button';
    copy.addEventListener('click', function () {
      try { navigator.clipboard.writeText(text).then(function () { copy.lastChild.textContent = 'Copied'; setTimeout(function () { copy.lastChild.textContent = 'Copy'; }, 1500); }); } catch (e) {}
    });
    row.appendChild(copy);
    if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
      var say = el('button', 'aai-speak', ICON_SPEAK + '<span>Listen</span>');
      say.type = 'button';
      say.addEventListener('click', function () { speak(text, say); });
      row.appendChild(say);
    }
    if (canRegenerate) {
      var again = el('button', 'aai-again', ICON.again + '<span>Regenerate</span>');
      again.type = 'button';
      again.addEventListener('click', regenerate);
      row.appendChild(again);
    }
    log.appendChild(row);
  }
  function chips() {
    var wrap = el('div', 'aai-chips');
    CHIPS.forEach(function (c) {
      var b = el('button', 'aai-chip');
      b.type = 'button';
      b.textContent = c;
      b.addEventListener('click', function () { ask(b.textContent); });
      wrap.appendChild(b);
    });
    log.appendChild(wrap);
  }
  function drawAll() {
    log.innerHTML = '';
    botRow(render(WELCOME));
    if (!messages.length) chips();
    messages.forEach(function (m, i) {
      if (m.role === 'user') userRow(m.content);
      else { botRow(render(m.content)); actionsRow(m.content, i === messages.length - 1); }
    });
    scrollDown();
  }
  function setBusy(on) {
    busy = on;
    sendBtn.classList.toggle('aai-stop', on);
    sendBtn.innerHTML = on ? ICON.stop : ICON.send;
    sendBtn.setAttribute('aria-label', on ? 'Stop reply' : 'Send message');
    sendBtn.disabled = !on && !input.value.trim();
  }
  function grow() { if (!input.value) { input.style.height = ''; return; } input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; input.classList.toggle('aai-scroll', input.scrollHeight > 120); }
  function section() {
    var a = document.querySelector('.panel.active');
    return a && SECTIONS.indexOf(a.id) >= 0 ? a.id : '';
  }
  function lang() {
    try { return localStorage.getItem('aiva-translate-lang') || (navigator.language || 'en').split('-')[0]; } catch (e) { return 'en'; }
  }

  function teamLink() {
    var transcript = messages.slice(-8).map(function (m) { return (m.role === 'user' ? 'Me: ' : 'Aiva AI: ') + m.content; }).join('\n\n');
    if (transcript.length > 1500) transcript = '…' + transcript.slice(-1500);
    var body = 'Hello Aiva team,\n\n[Please write your question here]\n\n' + (transcript ? '--- My chat with Aiva AI ---\n' + transcript : '');
    return 'mailto:' + TEAM_EMAIL + '?subject=' + encodeURIComponent('Help request from Aiva AI in the Aiva app') + '&body=' + encodeURIComponent(body);
  }

  // Recent turns that always fit the server limits (12 messages, 2,000 characters each, 12,000 in total),
  // so long conversations never block a follow-up question.
  function history() {
    var out = [], total = 0;
    for (var i = messages.length - 1; i >= 0 && out.length < 12; i--) {
      var c = String(messages[i].content || '').slice(0, 2000);
      if (total + c.length > 12000) break;
      total += c.length;
      out.unshift({ role: messages[i].role, content: c });
    }
    while (out.length && out[0].role !== 'user') out.shift();
    return out;
  }

  async function stream(bubble) {
    controller = new AbortController();
    var text = '', failed = null, complete = false;
    var res;
    try {
      res = await fetch(API, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ messages: history(), lang: lang(), section: section() })
      });
    } catch (e) {
      return { text: '', error: controller.signal.reason === 'timeout' ? 'timeout' : controller.signal.aborted ? 'stopped' : 'network' };
    }
    if (!res.ok || !res.body) {
      var info = {};
      try { info = await res.json(); } catch (e) {}
      return { text: '', error: res.status === 429 ? 'busy' : info.unavailable ? 'unavailable' : 'server' };
    }
    var reader = res.body.getReader(), decoder = new TextDecoder(), buffer = '';
    try {
      for (;;) {
        var r = await reader.read();
        if (r.done) break;
        buffer += decoder.decode(r.value, { stream: true });
        var i;
        while ((i = buffer.indexOf('\n\n')) >= 0) {
          var line = buffer.slice(0, i).trim();
          buffer = buffer.slice(i + 2);
          if (line.indexOf('data:') !== 0) continue;
          var ev;
          try { ev = JSON.parse(line.slice(5)); } catch (e) { continue; }
          if (ev.delta) { text += ev.delta; bubble.innerHTML = render(text); scrollDown(); }
          if (ev.error) failed = 'server';
          if (ev.done === true) complete = true;
        }
      }
    } catch (e) {
      failed = controller.signal.reason === 'timeout' ? 'timeout' : controller.signal.aborted ? 'stopped' : 'network';
    }
    return { text: text, error: failed || (complete ? null : 'network') };
  }

  var ERRORS = {
    timeout: 'The reply took too long. Try again.',
    network: "I couldn't connect just now. Please check your internet connection and try again.",
    busy: "You've sent a lot of messages in a short time. Please wait a few minutes and try again.",
    unavailable: 'Aiva AI is temporarily unavailable. Our team is happy to help by email.',
    server: 'Something went wrong while I was replying. Please try again, or email our team.'
  };

  async function run() {
    var ok = false;
    setBusy(true);
    var bubble = botRow('<span class="aai-typing" aria-label="Aiva AI is typing"><i></i><i></i><i></i></span>');
    scrollDown();
    var timeout = setTimeout(function () {
      if (controller) controller.abort('timeout');
    }, 60000);
    var result;
    try {
      result = await stream(bubble);
    } catch (e) {
      result = { text: '', error: 'server' };
    } finally {
      clearTimeout(timeout);
    }
    controller = null;
    if (!bubble.isConnected) {
      setBusy(false);
      return false;
    }
    var text = result.text.trim();
    if (text && (!result.error || result.error === 'stopped')) {
      if (result.error === 'stopped') text += ' …';
      messages.push({ role: 'assistant', content: text });
      save();
      bubble.innerHTML = render(text);
      actionsRow(text, true);
      clearOldRegenerate();
      ok = true;
      if (!root.classList.contains('aai-ok')) setAvailability('ok');
    } else if (result.error === 'stopped') {
      bubble.parentNode.remove();
    } else {
      var kind = result.error || 'server';
      bubble.parentNode.classList.add('aai-error');
      bubble.innerHTML = render(ERRORS[kind]) + '<p><a href="' + esc(teamLink()) + '">Email our team</a> · <a href="#" class="aai-retry">Try again</a></p>';
      var latest = messages.at(-1);
      var retry = bubble.querySelector('.aai-retry');
      retry.addEventListener('click', function (e) { e.preventDefault(); if (busy || messages.at(-1) !== latest) return; bubble.parentNode.remove(); run(); });
      if (kind === 'unavailable' || kind === 'network') setAvailability('down');
    }
    setBusy(false);
    scrollDown();
    return ok;
  }
  function clearOldRegenerate() {
    var all = log.querySelectorAll('.aai-again');
    for (var i = 0; i < all.length - 1; i++) all[i].remove();
  }

  function ask(text) {
    text = String(text || '').trim();
    if (!text || busy) return;
    var c = log.querySelector('.aai-chips');
    if (c) c.remove();
    messages.push({ role: 'user', content: text.slice(0, 2000) });
    save();
    userRow(text);
    input.value = '';
    grow();
    run();
  }
  async function regenerate() {
    if (busy || !messages.length || messages[messages.length - 1].role !== 'assistant') return;
    var conversation = messages;
    var previous = messages.pop();
    save();
    drawAll();
    var ok = await run();
    if (!ok && messages === conversation) { messages.push(previous); save(); drawAll(); scrollDown(); }
  }

  var lastFocus = null;
  function open() {
    lastFocus = document.activeElement;
    root.classList.add('aai-open');
    launch.setAttribute('aria-expanded', 'true');
    if (topBtn) topBtn.setAttribute('aria-expanded', 'true');
    panel.setAttribute('aria-hidden', 'false');
    if (!log.childNodes.length) drawAll();
    grow();
    setTimeout(function () { if (window.matchMedia('(min-width:561px)').matches) input.focus(); else panel.querySelector('.aai-close').focus(); scrollDown(); }, 60);
    lockScroll();
    checkAvailability();
  }
  function close() {
    stopSpeaking();
    if (listening && rec) { try { rec.stop(); } catch (e) {} }
    root.classList.remove('aai-open');
    launch.setAttribute('aria-expanded', 'false');
    if (topBtn) topBtn.setAttribute('aria-expanded', 'false');
    panel.setAttribute('aria-hidden', 'true');
    document.documentElement.style.overflow = '';
    hideMenu();
    (lastFocus && lastFocus.focus ? lastFocus : (topBtn || launch)).focus();
  }

  // ---------- Window size, drag-resize and text zoom ----------
  var menu = panel.querySelector('.aai-menu');
  var sizer = panel.querySelector('.aai-sizer');
  var zoomOut = panel.querySelector('.aai-zoom-out'), zoomIn = panel.querySelector('.aai-zoom-in');
  var zoomLabel = panel.querySelector('.aai-zoom output');
  var phone = window.matchMedia('(max-width:560px)');
  function lockScroll() {
    document.documentElement.style.overflow = root.classList.contains('aai-open') && view.size === 'full' ? 'hidden' : '';
  }
  function applyView() {
    ['s', 'm', 'l', 'full', 'custom'].forEach(function (k) { root.classList.toggle('aai-size-' + k, view.size === k); });
    panel.style.removeProperty('--aai-w'); panel.style.removeProperty('--aai-h'); panel.style.removeProperty('--aai-mh');
    if (view.size === 'custom') {
      if (view.w) panel.style.setProperty('--aai-w', view.w + 'px');
      if (view.h) panel.style.setProperty('--aai-h', view.h + 'px');
      if (view.mh) panel.style.setProperty('--aai-mh', view.mh + 'vh');
    }
    root.style.setProperty('--aai-zoom', view.zoom);
    zoomLabel.textContent = Math.round(view.zoom * 100) + '%';
    zoomOut.disabled = view.zoom <= ZOOMS[0];
    zoomIn.disabled = view.zoom >= ZOOMS[ZOOMS.length - 1];
    var opts = menu.querySelectorAll('.aai-opt');
    for (var i = 0; i < opts.length; i++) opts[i].setAttribute('aria-checked', String(opts[i].getAttribute('data-size') === view.size));
    lockScroll();
  }
  function hideMenu() { menu.classList.remove('aai-show'); sizer.setAttribute('aria-expanded', 'false'); }
  sizer.addEventListener('click', function (e) {
    e.stopPropagation();
    var show = !menu.classList.contains('aai-show');
    menu.classList.toggle('aai-show', show);
    sizer.setAttribute('aria-expanded', String(show));
    if (show) { var cur = menu.querySelector('[aria-checked=true]') || menu.querySelector('.aai-opt'); cur.focus(); }
  });
  menu.addEventListener('click', function (e) {
    e.stopPropagation();
    var opt = e.target.closest('.aai-opt');
    if (opt) { view.size = opt.getAttribute('data-size'); view.w = view.h = view.mh = 0; saveView(); applyView(); hideMenu(); sizer.focus(); scrollDown(); }
  });
  zoomOut.addEventListener('click', function () { var i = ZOOMS.indexOf(view.zoom); if (i > 0) { view.zoom = ZOOMS[i - 1]; saveView(); applyView(); } });
  zoomIn.addEventListener('click', function () { var i = ZOOMS.indexOf(view.zoom); if (i < ZOOMS.length - 1) { view.zoom = ZOOMS[i + 1]; saveView(); applyView(); } });
  document.addEventListener('click', function (e) { if (!menu.contains(e.target)) hideMenu(); });

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function startDrag(e, mode) {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    var rect = panel.getBoundingClientRect();
    var sx = e.clientX, sy = e.clientY;
    var handle = e.currentTarget;
    try { handle.setPointerCapture(e.pointerId); } catch (x) {}
    panel.style.transition = 'none';
    function move(ev) {
      view.size = 'custom';
      if (mode === 'corner') {
        view.w = Math.round(clamp(rect.width + (sx - ev.clientX), 300, window.innerWidth - 32));
        view.h = Math.round(clamp(rect.height + (sy - ev.clientY), 360, window.innerHeight - 44));
      } else {
        view.mh = Math.round(clamp((rect.height + (sy - ev.clientY)) / window.innerHeight * 100, 30, 100));
      }
      applyView();
    }
    function up() {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      panel.style.transition = '';
      if (mode === 'bar' && view.mh >= 96) { view.size = 'full'; view.mh = 0; applyView(); }
      saveView();
      scrollDown();
    }
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }
  var grip = panel.querySelector('.aai-grip'), bar = panel.querySelector('.aai-bar');
  grip.addEventListener('pointerdown', function (e) { startDrag(e, 'corner'); });
  bar.addEventListener('pointerdown', function (e) { startDrag(e, 'bar'); });
  // Keyboard resizing for accessibility: arrow keys on the grip.
  grip.addEventListener('keydown', function (e) {
    var d = { ArrowLeft: [20, 0], ArrowRight: [-20, 0], ArrowUp: [0, 20], ArrowDown: [0, -20] }[e.key];
    if (!d) return;
    e.preventDefault();
    var r = panel.getBoundingClientRect();
    view.size = 'custom';
    view.w = Math.round(clamp(r.width + d[0], 300, window.innerWidth - 32));
    view.h = Math.round(clamp(r.height + d[1], 360, window.innerHeight - 44));
    saveView(); applyView();
  });
  applyView();

  activate(launch, open);
  panel.querySelector('.aai-close').addEventListener('click', close);
  panel.querySelector('.aai-new').addEventListener('click', function () {
    if (controller) controller.abort();
    messages = []; save(); drawAll(); input.focus();
  });
  panel.querySelector('.aai-mail').addEventListener('click', function () { location.href = teamLink(); });
  panel.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.preventDefault(); if (menu.classList.contains('aai-show')) { hideMenu(); sizer.focus(); } else close(); return; }
    if (e.key === 'Tab') {
      var f = panel.querySelectorAll('button:not([disabled]),textarea,a[href]');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  log.addEventListener('click', function (e) {
    var a = e.target.closest('a.aai-go');
    if (!a) return;
    e.preventDefault();
    if (window.matchMedia('(max-width:800px)').matches || view.size === 'full') setTimeout(close, 0);
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) { if (controller) controller.abort(); return; }
    ask(input.value);
  });
  input.addEventListener('input', function () { grow(); if (!busy) sendBtn.disabled = !input.value.trim(); });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); }
  });

  // Keep the button and panel clear of the app's bottom navigation bar on phones.
  function placeLauncher() {
    var bar = document.querySelector('.bottom-nav');
    root.classList.toggle('aai-raised', !!(bar && getComputedStyle(bar).display !== 'none'));
  }

  // Small gold "A" icon (like the app icon) at the top of every screen, beside the "Aiva Pocket Hub" badge.
  function mountTop() {
    var top = document.querySelector('.main > .top') || document.querySelector('.top');
    if (!top) return;
    topBtn = document.createElement('button');
    topBtn.type = 'button';
    topBtn.className = 'aai-top';
    topBtn.title = 'Ask Aiva AI';
    topBtn.setAttribute('aria-label', 'Ask Aiva AI');
    topBtn.setAttribute('aria-haspopup', 'dialog');
    topBtn.setAttribute('aria-expanded', 'false');
    topBtn.setAttribute('translate', 'no');
    topBtn.innerHTML = '<span class="aai-top-orb" aria-hidden="true">' + ICON.spark + '</span><span class="aai-top-dot" aria-hidden="true"></span>';
    var wrap = document.createElement('div');
    wrap.className = 'aai-top-wrap';
    var pill = top.querySelector(':scope > .pill');
    if (pill) { top.insertBefore(wrap, pill); wrap.appendChild(pill); } else top.appendChild(wrap);
    wrap.appendChild(topBtn);
    activate(topBtn, function () { if (root.classList.contains('aai-open')) close(); else open(); });
    root.classList.add('aai-has-top');
    // Keep it at the top while scrolling: once the header scrolls away, the icon is pinned to the top-right corner.
    // Pinned as soon as the icon's own place has scrolled off the top (measured from the icon, not the whole header).
    var offset = 0, tick = false;
    function pinCheck() {
      tick = false;
      var hr = top.getBoundingClientRect();
      if (!topBtn.classList.contains('aai-pinned')) offset = topBtn.getBoundingClientRect().top - hr.top;
      topBtn.classList.toggle('aai-pinned', hr.top + offset < -8);
    }
    function schedulePin() { if (!tick) { tick = true; (window.requestAnimationFrame || setTimeout)(pinCheck); } }
    window.addEventListener('scroll', schedulePin, { passive: true });
    window.addEventListener('resize', schedulePin);
    pinCheck();
  }

  function mount() {
    if (!document.querySelector('link[href^="aiva-ai.css"]')) {
      var css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = 'aiva-ai.css?v=3';
      document.head.appendChild(css);
    }
    document.body.appendChild(root);
    mountTop();
    placeLauncher();
    window.addEventListener('resize', placeLauncher, { passive: true });
    checkAvailability();
    if (/[?&#]aiva-ai(=|&|$)/.test(location.search + location.hash)) open();
  }
  window.AivaAI = { open: open, close: close, size: function (k) { if (SIZES[k]) { view.size = k; saveView(); applyView(); } }, ask: function (t) { open(); ask(t); } };
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
