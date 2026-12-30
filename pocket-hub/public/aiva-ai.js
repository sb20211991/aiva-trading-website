/* Aiva AI — in-app assistant for the Aiva Super App (app.aivatrading.uk).
   Small floating button in the corner + chat panel. Replies stream from this app's own /api/aiva-ai. The conversation
   lives only in this tab (sessionStorage), except connected-account results, and is cleared with "New chat" or when the tab closes. Links like [Aiva Maps](#maps)
   open that app section. */
(function () {
  'use strict';
  if (window.AivaAI || !window.fetch) return;
  var API = '/api/aiva-ai';
  var ACCOUNTS = 'https://app.aivatrading.uk/api/aiva-accounts';
  var PROVIDERS = { gmail: 'Gmail', youtube: 'YouTube', facebook: 'Facebook' };
  var LANGUAGES = 'ar bg bn ca ckb cs da de el en en-GB en-US es fa fi fil fr he hi hr hu id is it ja ko ku lt lv ms nl no pa pl pt pt-BR ro ru sk sl sr sv sw ta th tr uk ur vi yue zh-CN zh-TW'.split(' ');
  var ICON_MIC = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var ICON_LIVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/></svg>';
  var SELF = document.currentScript && document.currentScript.src || '';
  var LIVE_SRC = SELF ? new URL('aiva-live.js?v=7', SELF).href : 'aiva-live.js?v=7';
  var SEE_SRC = SELF ? new URL('aiva-see.js?v=2', SELF).href : 'aiva-see.js?v=2';
  var ADS_SRC = SELF ? new URL('aiva-ads.js?v=1', SELF).href : 'aiva-ads.js?v=1';
  var ICON_SPEAK = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var STORE = 'aiva-app-ai-chat-v1';
  var TEAM_EMAIL = 'chia@aivatrading.uk';
  var WELCOME = "Hello, I'm **Aiva AI**, your advanced assistant in the Aiva app. Ask me anything: software engineering & coding, writing, business, flights and hotels, translation, offline maps, eSIMs, weather, or Gmail. I reply in your language.";
  var CHIPS = ['Write or debug code', 'How do I book a flight or hotel?', 'Stop ads on my phone', 'What can this app do?', 'Connect or search my Gmail'];
  var WELCOME_CKB = 'سڵاو! من **Aiva AI**م، یاریدەدەرت لە ئەپی Aiva. هەرچی دەتەوێت لێم بپرسە: نووسین، وەرگێڕان، پرۆگرامسازی، بازرگانی، گەشت و هوتێل، نەخشەی بێ ئینتەرنێت، eSIM، کەشوهەوا یان Gmail. بە زمانی خۆت وەڵامت دەدەمەوە.';
  var CHIPS_CKB = ['یارمەتیم بدە نامەیەک بنووسم', 'چۆن گەشت یان هوتێل حجز بکەم؟', 'ئەم ئەپە چی دەکات؟', 'چۆن بەبێ ئینتەرنێت نەخشە بەکاربهێنم؟'];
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
  var MODES = { auto: 'Auto', fast: 'Fast', pro: 'Code & Pro' };
  var view = loadView();
  function loadView() {
    var v = { size: 's', zoom: 1, w: 0, h: 0, mh: 0, mode: 'auto' };
    try { var o = JSON.parse(localStorage.getItem(PREFS) || '{}'); for (var k in v) if (o[k] != null) v[k] = o[k]; } catch (e) {}
    if (!SIZES[v.size] && v.size !== 'custom') v.size = 's';
    if (ZOOMS.indexOf(v.zoom) < 0) v.zoom = 1;
    if (!MODES[v.mode]) v.mode = 'auto';
    return v;
  }
  function saveView() { try { localStorage.setItem(PREFS, JSON.stringify(view)); } catch (e) {} }

  var messages = load();
  var busy = false, controller = null, availabilityCheck = null;
  var pendingConfirmation = null, connectionStatus = null, voiceMode = false;
  var activeSpeech = null;

  function load() {
    try { var m = JSON.parse(sessionStorage.getItem(STORE) || '[]'); return Array.isArray(m) ? m.slice(-30) : []; } catch (e) { return []; }
  }
  function save() { try { sessionStorage.setItem(STORE, JSON.stringify(messages.filter(function (m) { return !m.private; }).slice(-30))); } catch (e) {} }
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // Small, safe markdown: bold, italics, links (site paths, Companies House, mailto, tel), bullet and numbered lists.
  function safeHref(url) {
    if (/^\/?#stopads$/.test(url)) return '#stopads';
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
      if (href === '#stopads') return '<a href="#stopads" class="aai-go aai-stopads">' + text + '</a>';
      if (href.charAt(0) === '#') return '<a href="' + esc(href) + '" data-go="' + esc(href.slice(1)) + '" class="aai-go">' + text + '</a>';
      var ext = /^https:/.test(href) && !/^https:\/\/app\.aivatrading\.uk/.test(href);
      return '<a href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + text + '</a>';
    });
    s = s.replace(/([\w.+-]+@[\w-]+\.[\w.-]+\w)(?![^<]*<\/a>)/g, '<a href="mailto:$1">$1</a>');
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
    return s;
  }
  function render(md) {
    var out = [], list = null, code = null;
    function closeList() { if (list) { out.push('</' + list.type + '>'); list = null; } }
    function flushCode() {
      if (!code) return;
      var lang = code.lang ? esc(code.lang) : 'code';
      out.push('<div class="aai-code"><div class="aai-code-head"><span>' + lang + '</span><button type="button" class="aai-code-copy">Copy</button></div><pre><code>' + esc(code.lines.join('\n')) + '</code></pre></div>');
      code = null;
    }
    var rows = null;
    function flushRows() {
      if (!rows) return;
      var cells = rows.map(function (r) { return r.trim().replace(/^\||\|$/g, '').split('|'); });
      rows = null;
      if (cells[1] && cells[1].every(function (c) { return /^\s*:?-+:?\s*$/.test(c); })) cells.splice(1, 1);
      out.push('<div class="aai-table" tabindex="0"><table>' + cells.map(function (r, i) { var tag = i ? 'td' : 'th'; return '<tr>' + r.map(function (c) { return '<' + tag + '>' + inline(c.trim()) + '</' + tag + '>'; }).join('') + '</tr>'; }).join('') + '</table></div>');
    }
    String(md).split(/\n/).forEach(function (line) {
      var fence = line.match(/^\s*```([a-zA-Z0-9_+.#-]*)\s*$/);
      if (fence) {
        flushRows();
        if (code) flushCode();
        else { closeList(); code = { lang: fence[1] || '', lines: [] }; }
        return;
      }
      if (code) { code.lines.push(line); return; }
      if (/^\s*\|.*\|\s*$/.test(line)) { closeList(); (rows = rows || []).push(line); return; }
      flushRows();
      var b = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/);
      if (b) {
        var type = b[1] ? 'ol' : 'ul';
        if (!list || list.type !== type) { closeList(); list = { type: type }; out.push('<' + type + '>'); }
        out.push('<li>' + inline(b[2]) + '</li>');
        return;
      }
      closeList();
      var hm = line.match(/^#{1,6}\s+(.*)$/);
      if (hm) { if (hm[1].trim()) out.push('<h4>' + inline(hm[1]) + '</h4>'); return; }
      if (line.trim()) out.push('<p>' + inline(line) + '</p>');
    });
    flushRows();
    flushCode();
    closeList();
    return out.join('');
  }

  // ---------- UI ----------
  var root = el('div', 'aai-root');
  root.setAttribute('data-aiva-ai', '');
  var launch = el('button', 'aai-launch', '<span class="aai-top-orb" aria-hidden="true">' + ICON.spark + '</span><span class="aai-dot" aria-hidden="true"></span><span class="aai-sr">Ask Aiva AI</span>');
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
    '<div class="aai-options"><div class="aai-modes" role="group" aria-label="Assistant mode">' +
    Object.keys(MODES).map(function (k) { return '<button type="button" class="aai-mode" data-mode="' + k + '" aria-pressed="' + (view.mode === k ? 'true' : 'false') + '">' + MODES[k] + '</button>'; }).join('') +
    '</div><details class="aai-help aai-connections"><summary>Connected accounts</summary><div class="aai-help-body aai-accounts" aria-live="polite"></div></details>' +
    '<details class="aai-help aai-language-choice"><summary>Language and voice</summary><div class="aai-help-body">' +
    '<label>Assistant language <select class="aai-lang"></select></label>' +
    '<label class="aai-voice-mode" hidden><input type="checkbox"> Voice conversation</label></div></details>' +
    '<details class="aai-help"><summary>Device help</summary><div class="aai-help-body">' +
    '<p><strong>Microphone</strong> Check for a muted input, allow the microphone in this site’s browser permissions, and choose the correct input in your device settings.</p>' +
    '<button type="button" class="aai-mic-check">Check microphone access</button><p class="aai-mic-result" role="status"></p>' +
    '<p><strong>Ads and pop-ups</strong> Block most ads on this device and check that it worked.</p><button type="button" class="aai-ads-start">Stop ads on this device</button>' +
    '<p><strong>Stuck or closed tab</strong> Reload the tab. To reopen a closed tab, press Ctrl+Shift+T (Windows/Linux) or Cmd+Shift+T (Mac).</p>' +
    '<p><strong>YouTube won’t load</strong> Try a private window, then check the connection or try another browser.</p>' +
    '</div></details></div><form class="aai-form" novalidate>' +
    '<label class="aai-sr" for="aai-input">Message Aiva AI</label>' +
    '<textarea id="aai-input" class="aai-input" dir="auto" rows="1" maxlength="30000" placeholder="Ask anything, paste code, or speak in any language…" autocomplete="off"></textarea>' +
    '<button type="button" class="aai-mic" aria-label="Speak your message" title="Speak your message" hidden>' + ICON_MIC + '</button>' +
    '<button type="button" class="aai-live-btn" aria-label="Start Live Voice" title="Live Voice: talk with Aiva" hidden>' + ICON_LIVE + '</button>' +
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
  var connections = panel.querySelector('.aai-connections');
  var accountBox = panel.querySelector('.aai-accounts');
  var languageChoice = panel.querySelector('.aai-lang');
  var voiceOption = panel.querySelector('.aai-voice-mode');
  var voiceToggle = voiceOption.querySelector('input');
  setupLanguage();
  connections.addEventListener('toggle', function () { if (connections.open) refreshAccounts(); });
  panel.querySelectorAll('.aai-options details').forEach(function (details) {
    details.addEventListener('toggle', function () {
      if (details.open) panel.querySelectorAll('.aai-options details[open]').forEach(function (other) { if (other !== details) other.open = false; });
    });
  });
  panel.querySelector('.aai-ads-start').addEventListener('click', showAds);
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
  function timeoutFetch(url, options, timeout) {
    var abort = new AbortController();
    var timer = setTimeout(function () { abort.abort(); }, timeout);
    return fetch(url, Object.assign({}, options, { signal: abort.signal })).finally(function () { clearTimeout(timer); });
  }
  function checkAvailability() {
    if (availabilityCheck) return availabilityCheck;
    availabilityCheck = timeoutFetch(API, { headers: { Accept: 'application/json' }, cache: 'no-store' }, 12000)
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
  function activate(button, handle) {
    button.addEventListener('click', function (event) {
      try { handle(event); } catch (error) { showFailure(); }
    });
  }

  // ---------- Voice: speak a question and listen to answers ----------
  // Two ways to listen, chosen automatically:
  // 1. The browser's own speech recognition. It stays open through natural pauses and ends after a short silence once
  //    something was heard, when the microphone is tapped again. There is no time limit.
  // 2. Where the browser has no speech recognition or its speech service is unavailable (an iPhone Home Screen app,
  //    Siri & Dictation turned off, in-app browsers, Firefox, or a language the device cannot recognise), Aiva records
  //    the microphone itself and the app's own speech recogniser writes down what was said. Aiva does not store the audio.
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var AudioCtx = window.AudioContext || window.webkitAudioContext;
  var micBtn = panel.querySelector('.aai-mic');
  var canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && AudioCtx);
  var listener = null, listening = false;
  var QUIET_MS = 1300, WAIT_MS = 9000;
  var SERVER_VOICE = 'aiva-app-ai-server-voice';
  // Speech languages (or '*' for every language) that this tab hears through Aiva's recogniser instead of the browser's.
  var serverVoice = {};
  try { serverVoice = JSON.parse(sessionStorage.getItem(SERVER_VOICE) || '{}') || {}; } catch (e) { serverVoice = {}; }
  var canSpeak = !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
  voiceOption.hidden = !(SR || canRecord) || !canSpeak;
  function speechLang() {
    var l = lang();
    if (l === 'en') return /^en\b/i.test(navigator.language || '') ? navigator.language : 'en-GB';
    return { zh: 'zh-CN', yue: 'yue-Hant-HK', ckb: 'ckb-IQ', ku: 'ku-TR', fil: 'fil-PH' }[l] || l;
  }
  function voiceNote(text) { var b = botRow(render(text)); b.parentNode.classList.add('aai-error'); scrollDown(); }
  // state: false (idle), true (listening) or 'working' (writing down what was said)
  function setMic(state) {
    listening = state === true;
    var label = state === true ? 'Stop listening' : state === 'working' ? 'Writing down what you said' : 'Speak your message';
    micBtn.classList.toggle('aai-listening', state === true);
    micBtn.classList.toggle('aai-working', state === 'working');
    micBtn.setAttribute('aria-label', label);
    micBtn.title = label;
    micBtn.setAttribute('aria-pressed', String(state === true));
    micBtn.setAttribute('aria-busy', String(state === 'working'));
  }
  function useServerVoice() { return !SR || !!serverVoice['*'] || !!serverVoice[speechLang()]; }
  function preferServerVoice(key) {
    serverVoice[key] = 1;
    try { sessionStorage.setItem(SERVER_VOICE, JSON.stringify(serverVoice)); } catch (e) {}
  }
  function joinText() {
    return Array.prototype.slice.call(arguments).map(function (p) { return String(p || '').trim(); }).filter(Boolean).join(' ');
  }
  function baseText() { return input.value ? input.value.replace(/\s+$/, '') + ' ' : ''; }
  function showHeard(base, text) {
    input.value = base + text;
    grow();
    sendBtn.disabled = !canSend();
  }
  // Listening has ended with text: a voice conversation sends it, otherwise it waits in the box to be checked.
  function heardAll(base, text) {
    if (voiceMode && text.trim()) ask(base + text);
    else if (root.classList.contains('aai-open') && !voiceMode) input.focus();
  }
  function nothingHeard() { voiceNote('I didn’t hear anything. Tap the microphone and speak, or type your message.'); }
  function cancelListening() {
    var old = listener;
    listener = null;
    if (old) old.cancel();
    setMic(false);
  }
  function startListening() {
    if (listener || busy || pendingConfirmation || !root.classList.contains('aai-open')) return;
    if (!useServerVoice()) { listenOnDevice(); return; }
    if (canRecord) recordForServer();
    else voiceNote('Voice input is not available in this browser. Type your message, or use the microphone key on your keyboard.');
  }

  // 1. The browser's speech recognition, restarted quietly when the browser ends a session on a pause.
  function listenOnDevice() {
    stopSpeaking();
    var base = baseText(), committed = '', fin = '', interim = '', heard = false, failure = '';
    var t0 = Date.now(), restarts = [], timer = null, safety = null, stopping = false, ended = false, current = null;
    var self = { cancel: function () { end(true); }, stop: function () { stop(); }, working: function () { return false; } };
    listener = self;
    setMic(true);
    function said() { return joinText(committed, fin, interim); }
    function arm() {
      clearTimeout(timer);
      timer = setTimeout(stop, heard ? QUIET_MS : WAIT_MS);
    }
    function end(cancelled) {
      if (ended) return;
      ended = true;
      clearTimeout(timer); clearTimeout(safety);
      var r = current;
      current = null;
      if (r) { r.onresult = r.onerror = r.onend = null; try { r.abort(); } catch (e) {} }
      if (listener === self) { listener = null; setMic(false); }
      if (cancelled) return;
      var text = said();
      if (!text) { nothingHeard(); return; }
      showHeard(base, text);
      heardAll(base, text);
    }
    function stop() {
      if (ended || stopping) return;
      stopping = true;
      clearTimeout(timer);
      if (!current) { end(false); return; }
      try { current.stop(); } catch (e) { end(false); return; }
      safety = setTimeout(function () { end(false); }, 2500);
    }
    function fail(code) {
      var text = said();
      end(true);
      if (text) showHeard(base, text);
      if (code === 'audio-capture') {
        voiceNote('No microphone is available. It may be in use by another app. Close that app and tap the microphone again.');
        return;
      }
      // The browser's speech service is missing, switched off or doesn't know this language: Aiva listens itself.
      if (canRecord) {
        // A denied permission is tried once only; a missing service or language is remembered for this tab.
        if (code !== 'not-allowed') preferServerVoice(code === 'language-not-supported' ? speechLang() : '*');
        recordForServer(text ? base + text + ' ' : base);
        return;
      }
      voiceNote({
        'not-allowed': 'Allow the microphone for Aiva in your browser settings, then tap the microphone again.',
        'service-not-allowed': 'Speech recognition is turned off here. Turn on dictation in your device settings, or type your message.',
        'language-not-supported': 'Voice input in this language is not available on this device. Choose another language under Language and voice, or type your message.',
        network: 'Voice input needs an internet connection. Check your connection and tap the microphone again.'
      }[code] || 'Voice input stopped. Tap the microphone to try again, or type your message.');
    }
    function session() {
      var r = new SR();
      current = r;
      r.lang = speechLang();
      r.continuous = true;
      r.interimResults = true;
      r.maxAlternatives = 1;
      r.onresult = function (e) {
        if (current !== r) return;
        var f = '', i2 = '';
        for (var i = 0; i < e.results.length; i++) {
          var t = String(e.results[i][0] && e.results[i][0].transcript || '').trim();
          if (!t) continue;
          // Android Chrome repeats the whole utterance in each new final result in continuous mode.
          if (e.results[i].isFinal) f = f && t.toLowerCase().indexOf(f.toLowerCase()) === 0 ? t : joinText(f, t);
          else i2 = joinText(i2, t);
        }
        fin = f; interim = i2;
        if (said()) heard = true;
        showHeard(base, said());
        if (!stopping) arm();
      };
      r.onerror = function (e) {
        if (current !== r) return;
        var code = e.error || 'unknown';
        if (code === 'no-speech' || code === 'aborted') return; // a pause: the session restarts when it ends
        failure = code;
      };
      r.onend = function () {
        if (current !== r) return;
        committed = joinText(committed, fin, interim);
        fin = interim = '';
        current = null;
        if (failure && !(failure === 'network' && committed && restarts.length < 3)) { fail(failure); return; }
        failure = '';
        if (stopping) { end(false); return; }
        var now = Date.now();
        restarts = restarts.filter(function (t) { return now - t < 10000; });
        restarts.push(now);
        if (restarts.length > 8) { end(false); return; }
        setTimeout(function () {
          if (ended) return;
          if (stopping || listener !== self) end(false);
          else begin();
        }, 80);
      };
      return r;
    }
    function begin() {
      var r = session();
      try { r.start(); } catch (e) { current = null; fail(e && e.name === 'NotAllowedError' ? 'not-allowed' : 'start-failed'); }
    }
    arm();
    begin();
  }

  // 2. Aiva's own recogniser (aiva-live.js): the microphone is cut at natural pauses and each part is written down while
  //    the user keeps speaking, for as long as they like.
  function recordForServer(startText) {
    if (listener || busy || pendingConfirmation || !root.classList.contains('aai-open')) return;
    if (!window.AivaLive) { loadLive().then(function () { recordForServer(startText); }, function () { voiceNote('Voice input could not load. Check your connection and try again.'); }); return; }
    stopSpeaking();
    var base = startText != null ? startText : baseText(), hint = String(lang() || '').split('-')[0] === 'zh' ? 'zh-CN' : String(lang() || '').toLowerCase().split('-')[0];
    var self = { cancel: function () { take.cancel(); }, stop: function () { setMic('working'); take.finish(); }, working: function () { return take.busy(); } };
    listener = self;
    setMic(true);
    var take = window.AivaLive.dictate({
      lang: function () { return languageChoice.value ? hint : 'auto'; }, prefer: function () { return hint; }, quietMs: QUIET_MS,
      onPartial: function (text) { if (listener === self) showHeard(base, text); },
      onEnd: function (text, problem) {
        if (listener !== self) return; // cancelled meanwhile: a new chat, a closed window or a typed message
        listener = null;
        setMic(false);
        if (text) { showHeard(base, text); heardAll(base, text); }
        else if (problem) voiceNote(problem + ' You can still type your message.');
        else nothingHeard();
      }
    });
  }

  // ---------- Live Voice: a hands-free spoken conversation (aiva-live.js) ----------
  var live = null, liveLoading = null;
  var adsLoading = null;
  function loadAds() {
    if (window.AivaAds) return Promise.resolve();
    if (!adsLoading) {
      adsLoading = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = ADS_SRC;
        script.onload = resolve;
        script.onerror = function () { adsLoading = null; script.remove(); reject(new Error('stop ads')); };
        document.head.appendChild(script);
      });
    }
    return adsLoading;
  }
  // The steps need room on a phone: full screen until the chat is minimised. The chosen window size is kept.
  var sizeBefore = '';
  function adsRoom(bubble) {
    if (!sizeBefore && !live && view.size !== 'full' && window.matchMedia('(max-width:800px)').matches) { sizeBefore = view.size; view.size = 'full'; applyView(); }
    log.scrollTo({ top: log.scrollTop + bubble.getBoundingClientRect().top - log.getBoundingClientRect().top - 8, behavior: 'instant' });
  }
  function sizeBack() { if (!sizeBefore) return; if (view.size === 'full') { view.size = sizeBefore; applyView(); saveView(); } sizeBefore = ''; }
  // Opened from a button or a link: needs no AI, so it also works while the chat service is busy.
  async function showAds() {
    if (busy) return;
    panel.querySelectorAll('.aai-options details[open]').forEach(function (detail) { detail.open = false; });
    var bubble = botRow('');
    try { await loadAds(); bubble.innerHTML = render(window.AivaAds.say(lang()).split('\n\n')[0]); bubble.appendChild(window.AivaAds.card(lang())); }
    catch (e) { bubble.innerHTML = render('This guide could not load. Check your connection and try again.'); }
    adsRoom(bubble);
  }
  // ---------- Showing Aiva photos, videos and the camera (aiva-see.js) ----------
  // Pictures stay in this page's memory only, so a follow-up question about them works until the page closes.
  var see = null, seeLoading = false, liveView = null, pictures = new WeakMap(), shown = null;
  function canSend() { return !!input.value.trim() || !!see && see.ready(); }
  function loadSee() {
    if (see || seeLoading) return;
    seeLoading = true;
    var script = document.createElement('script');
    script.src = SEE_SRC;
    script.onload = function () { see = window.AivaSee.setup({ form: form, input: input, lang: lang, stt: '/api/hub-stt', mount: root, note: voiceNote, live: canRecord ? function () { startLive(true); } : null, changed: function () { if (!busy) sendBtn.disabled = !canSend(); } }); see.disable(busy); };
    script.onerror = function () { seeLoading = false; script.remove(); };
    document.head.appendChild(script);
  }
  function liveSeen() { var images = liveView.frames(); return images.length ? window.AivaSee.fit({ kind: 'camera', images: images }) : null; }
  // Where current information came from. Only plain web links are shown.
  function sourcesRow(bubble, sources, spoken) {
    var list = (Array.isArray(sources) ? sources : []).filter(function (s) { return s && /^https?:\/\//i.test(s.url) && s.title; }).slice(0, 6);
    if (!list.length || live && !spoken) return;
    var box = el('div', 'aai-sources');
    box.appendChild(el('span')).textContent = sorani() ? 'سەرچاوەکان' : 'Looked up';
    list.forEach(function (s) {
      var a = el('a'); a.href = s.url; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; a.dir = 'auto';
      a.textContent = String(s.title).slice(0, 90) + (s.from ? ' · ' + String(s.from).slice(0, 40) : '');
      box.appendChild(a);
    });
    bubble.appendChild(box);
  }
  function loadLive() {
    if (window.AivaLive) return Promise.resolve();
    if (!liveLoading) {
      liveLoading = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = LIVE_SRC;
        script.onload = resolve;
        script.onerror = function () { liveLoading = null; script.remove(); reject(new Error('live voice')); };
        document.head.appendChild(script);
      });
    }
    return liveLoading;
  }
  function settled() { return new Promise(function (resolve) { (function look() { if (busy) setTimeout(look, 25); else resolve(); })(); }); }
  function pendingSummary() { return pendingConfirmation && pendingConfirmation.summary || ''; }
  // show: open with the camera on, so the user can talk about what it sees.
  function startLive(show) {
    if (live || !canRecord) return;
    if (!window.AivaLive) { loadLive().then(function () { startLive(show); }, function () { voiceNote('Live Voice could not load. Check your connection and try again.'); }); return; }
    if (controller) controller.abort();
    cancelListening();
    stopSpeaking();
    voiceMode = voiceToggle.checked = false;
    dismissConfirmation();
    live = { onText: null, result: null };
    if (!window.AivaLive.open({
      icon: ICON.spark, mount: root, lang: lang,
      // Runs through the normal chat, so Gmail, travel, weather, translation and navigation work by voice, every
      // change still needs its own approval, and the conversation is in the chat afterwards.
      ask: async function (text, options) {
        if (busy && controller) controller.abort();
        await settled();
        if (!live) return { error: 'stopped' };
        if (options.replace) dropLastTurn();
        live.onText = options.onText; live.result = {}; live.stopped = options.stopped || '';
        ask(text);
        await settled();
        return live ? Object.assign({ confirm: pendingSummary() }, live.result) : { error: 'stopped' };
      },
      abort: function () { if (busy && controller) controller.abort(); },
      confirm: async function (yes) {
        var row = pendingConfirmation && pendingConfirmation.row;
        if (!row) return {};
        live.onText = null; live.result = {};
        row.querySelectorAll('button')[yes ? 0 : 1].click();
        await settled();
        return live ? live.result : {};
      },
      render: render,
      links: function (list) { var holder = el('div'); sourcesRow(holder, list, true); return holder.firstChild; },
      results: function (items) { var holder = el('div'); addResult(holder, { items: items }); return holder.firstChild; },
      // The camera shows Aiva what the user is talking about; its pictures go with each question while it is on.
      camera: window.AivaSee && window.AivaSee.canCamera ? { icon: window.AivaSee.icon, now: show === true, toggle: async function (holder) {
        if (liveView) { liveView.stop(); liveView = null; return false; }
        var view = window.AivaSee.view(holder, lang());
        await view.start();
        if (!live) { view.stop(); return false; }
        liveView = view; return true;
      } } : null,
      closed: function (bye) {
        live = null;
        if (bye) close(); // the user said goodbye
        if (liveView) { liveView.stop(); liveView = null; }
        if (busy && controller) controller.abort();
        settled().then(function () { if (!pendingConfirmation && messages.some(function (m) { return m.role === 'assistant' && window.AivaLive.isRich(m.content); })) drawAll(); scrollDown(); });
      }
    })) live = null;
  }
  // The user carried on speaking, or the connection dropped: the unfinished exchange is replaced, not repeated.
  function dropLastTurn() {
    if (messages.length && messages[messages.length - 1].role === 'assistant') messages.pop();
    if (messages.length && messages[messages.length - 1].role === 'user') messages.pop();
    save();
    drawAll();
  }
  var liveBtn = panel.querySelector('.aai-live-btn');
  liveBtn.hidden = !canRecord;
  activate(liveBtn, startLive);
  micBtn.hidden = !(SR || canRecord);
  micBtn.addEventListener('click', function () {
    if (!listener) { startListening(); return; }
    if (!listener.working()) listener.stop();
  });
  voiceToggle.addEventListener('change', function () {
    voiceMode = voiceToggle.checked;
    if (voiceMode) {
      panel.querySelector('.aai-language-choice').open = false;
      startListening();
    } else { cancelListening(); stopSpeaking(); }
  });
  function plain(t) { return String(t).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim(); }
  function stopSpeaking() {
    var active = activeSpeech;
    activeSpeech = null;
    if (active && active.button) {
      active.button.classList.remove('aai-on');
      active.button.lastChild.textContent = 'Listen';
    }
    try { if (active && canSpeak) window.speechSynthesis.cancel(); } catch (e) {}
  }
  function speak(text, btn, locale) {
    var toggle = btn && btn.classList.contains('aai-on');
    stopSpeaking();
    if (toggle || !canSpeak || !plain(text)) return;
    try {
      var utterance = new window.SpeechSynthesisUtterance(plain(text));
      utterance.lang = locale || speechLang();
      var active = { utterance: utterance, button: btn };
      activeSpeech = active;
      utterance.onend = utterance.onerror = function (event) {
        if (activeSpeech !== active) return;
        stopSpeaking();
      };
      if (btn) { btn.classList.add('aai-on'); btn.lastChild.textContent = 'Stop'; }
      window.speechSynthesis.speak(utterance);
    } catch (e) { stopSpeaking(); }
  }

  async function accountRequest(body, signal) {
    var options = { credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' } };
    if (body) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    var response = signal
      ? await fetch(ACCOUNTS, Object.assign(options, { signal: signal }))
      : await timeoutFetch(ACCOUNTS, options, 15000);
    var data = await response.json().catch(function () { return {}; });
    if (!response.ok || data.error) {
      var err = new Error('Aiva account request failed');
      err.code = data.code;
      err.provider = data.provider;
      if (typeof data.error === 'string') err.publicMessage = data.error.slice(0, 300);
      throw err;
    }
    return data;
  }
  function accountMessage(text) {
    var status = el('p');
    status.textContent = text;
    accountBox.appendChild(status);
  }
  function accountSetupMessage(id) {
    return id === 'gmail'
      ? 'The Aiva site owner needs to finish Google authorization before you can connect Gmail.'
      : PROVIDERS[id] + ' account setup is still pending on Aiva.';
  }
  function gmailDisclosure(id) {
    var disclosure = el('p', 'aai-gmail-disclosure');
    disclosure.id = id;
    disclosure.textContent = 'Aiva reads matching Gmail messages, or who the emails in your inbox are from, when you ask, and organizes, drafts, replies to or sends messages only after your confirmation. It stores encrypted authorization so you can reuse the connection. Gmail results stay outside the AI model.';
    var privacy = el('a');
    privacy.href = 'https://aivatrading.uk/privacy.html#assistant-privacy';
    privacy.target = '_blank';
    privacy.rel = 'noopener noreferrer';
    privacy.textContent = ' Assistant privacy policy';
    disclosure.appendChild(privacy);
    return disclosure;
  }
  var connectionPromptId = 0;
  function showConnectionPrompt(bubble, id, status, intent, reconnect) {
    var paragraph = el('p');
    bubble.appendChild(paragraph);
    if (!status || !status.available) {
      paragraph.textContent = accountSetupMessage(id);
      return paragraph.textContent;
    }
    if (status.connected && !reconnect) {
      var criteria = {
        trash: 'Which messages should I move to Trash? Give me a sender, subject, or date range.',
        search: 'What messages should I look for? Give me a sender, subject, or search term.',
        archive: 'Which messages should I archive? Give me a sender, subject, or date range.',
        label: 'Which messages should I label, and what label should I apply?',
        send: 'Who should receive the message? Give me the address, subject, and message.'
      };
      paragraph.textContent = PROVIDERS[id] + ' is connected.' + (Object.prototype.hasOwnProperty.call(criteria, intent) ? ' ' + criteria[intent] : '');
      return paragraph.textContent;
    }
    var provider = id === 'facebook' ? 'Meta' : 'Google';
    paragraph.textContent = (reconnect ? 'Reconnect' : 'Connect') + ' ' + PROVIDERS[id] + ' by approving access on ' + provider + '.';
    var button = el('button', 'aai-chip');
    button.type = 'button';
    button.textContent = (reconnect ? 'Reconnect ' : 'Connect ') + PROVIDERS[id];
    if (id === 'gmail') {
      var disclosure = gmailDisclosure('aai-inline-gmail-disclosure-' + ++connectionPromptId);
      button.setAttribute('aria-describedby', disclosure.id);
      bubble.appendChild(disclosure);
    }
    button.addEventListener('click', function () {
      changeAccount(id, false, button, function (text) { bubble.appendChild(el('p')).textContent = text; });
    });
    bubble.appendChild(button);
    return paragraph.textContent;
  }
  async function refreshAccounts() {
    accountBox.replaceChildren();
    if (connectionStatus) accountMessage(connectionStatus);
    var progress = el('p');
    progress.textContent = 'Checking connections…';
    accountBox.appendChild(progress);
    try {
      var data = await accountRequest();
      if (!progress.isConnected) return;
      progress.remove();
      Object.keys(PROVIDERS).forEach(function (id) {
        var provider = data.providers && data.providers[id];
        var row = el('div', 'aai-account-row');
        var label = el('span');
        label.textContent = PROVIDERS[id] + (provider && provider.connected && provider.accountLabel ? ' · ' + provider.accountLabel : '');
        row.appendChild(label);
        if (!provider || (!provider.available && !provider.connected)) {
          var unavailable = el('span');
          unavailable.textContent = id === 'gmail' ? 'Google setup pending' : 'Unavailable';
          row.appendChild(unavailable);
        } else {
          var button = el('button', 'aai-chip');
          button.type = 'button';
          button.textContent = provider.connected ? 'Disconnect' : 'Connect';
          button.setAttribute('aria-label', button.textContent + ' ' + PROVIDERS[id]);
          button.addEventListener('click', function () { changeAccount(id, provider.connected, button); });
          row.appendChild(button);
        }
        if (id === 'gmail' && provider && provider.available && !provider.connected) {
          button.setAttribute('aria-describedby', 'aai-gmail-disclosure');
          accountBox.appendChild(gmailDisclosure('aai-gmail-disclosure'));
        }
        accountBox.appendChild(row);
      });
    } catch (e) {
      progress.textContent = e.publicMessage || 'Connections are temporarily unavailable.';
    }
  }
  async function changeAccount(id, disconnect, button, showError) {
    button.disabled = true;
    try {
      if (disconnect) {
        var disconnected = await accountRequest({ operation: 'disconnect', provider: id });
        connectionStatus = typeof disconnected.summary === 'string' ? disconnected.summary : PROVIDERS[id] + ' disconnected.';
        refreshAccounts();
        return;
      }
      var here = new URL(location.href);
      here.searchParams.set('aiva-ai', '1');
      var data = await accountRequest({ operation: 'connect', provider: id, returnTo: here.href });
      var authorization = new URL(data.authorizeUrl);
      if (authorization.protocol !== 'https:' || authorization.username || authorization.password || authorization.port || !/^(accounts\.google\.com|www\.facebook\.com)$/.test(authorization.hostname)) throw new Error('Invalid authorization URL');
      location.assign(authorization.href);
    } catch (e) {
      button.disabled = false;
      (showError || accountMessage)(e.publicMessage || 'Could not update the connection. Try again.');
    }
  }
  function dismissConfirmation() {
    if (!pendingConfirmation) return;
    pendingConfirmation.row.remove();
    pendingConfirmation = null;
  }
  function showConfirmation(bubble, confirmation) {
    if (typeof confirmation.id !== 'string' || typeof confirmation.summary !== 'string') return;
    dismissConfirmation();
    var row = el('div', 'aai-confirm');
    var summary = el('p');
    summary.textContent = confirmation.summary;
    row.appendChild(summary);
    var confirm = el('button', 'aai-chip');
    confirm.type = 'button';
    confirm.textContent = 'Confirm action';
    row.appendChild(confirm);
    var cancel = el('button', 'aai-chip');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    row.appendChild(cancel);
    bubble.appendChild(row);
    pendingConfirmation = { row: row, summary: confirmation.summary };
    confirm.addEventListener('click', function () {
      if (busy || !pendingConfirmation || pendingConfirmation.row !== row) return;
      dismissConfirmation();
      stopSpeaking();
      run(confirmation.id);
    });
    cancel.addEventListener('click', function () {
      dismissConfirmation();
      stopSpeaking();
      bubble.appendChild(el('p')).textContent = 'Action cancelled.';
    });
  }
  function resultLink(value) {
    if (typeof value !== 'string') return null;
    try {
      var url = new URL(value, location.origin);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
      var path = url.pathname;
      if (url.hostname === 'www.youtube.com' && (path === '/watch' || path === '/results' || /^\/channel\/[\w-]+$/.test(path))) return url.href;
      if (url.hostname === 'www.facebook.com' && /^\/[\w.]+(?:\/posts\/[\w.]+)?\/?$/.test(path)) return url.href;
      if (url.hostname === 'mail.google.com' && path.indexOf('/mail/') === 0) return url.href;
      if (/^(www\.)?aivatrading\.uk$/.test(url.hostname) && /^\/(?:shop\.html)?$/.test(path)) return url.href;
      if (url.hostname === 'app.aivatrading.uk' && path === '/' && /^#[a-z]+$/.test(url.hash)) return url.href;
    } catch (e) {}
    return null;
  }
  function addResult(bubble, result) {
    if (!result || typeof result !== 'object') return;
    if (typeof result.title === 'string') bubble.appendChild(el('p')).textContent = result.title;
    if (!Array.isArray(result.items) || !result.items.length) return;
    var list = el('ul', 'aai-results');
    result.items.slice(0, 30).forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      var title = item.title || item.label || item.subject;
      var detail = item.detail || [item.from, item.date].filter(Boolean).join(' · ');
      if (typeof title !== 'string' && !detail) return;
      var li = el('li');
      var url = resultLink(item.url);
      var label = el(url ? 'a' : 'strong');
      label.textContent = (typeof title === 'string' ? title : '(No subject)').slice(0, 500);
      if (url) { label.href = url; label.target = '_blank'; label.rel = 'noopener noreferrer'; }
      li.appendChild(label);
      if (typeof detail === 'string' && detail) li.appendChild(el('div')).textContent = detail.slice(0, 1500);
      // Inbox overview: asks for this sender's emails, which then shows the usual preview to confirm.
      if (!live && typeof item.sender === 'string' && /^[\w.+-]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(item.sender)) {
        var clear = el('button', 'aai-chip');
        clear.type = 'button';
        clear.textContent = 'Move to Trash';
        clear.setAttribute('aria-label', 'Move emails from ' + item.sender + ' to Trash');
        clear.addEventListener('click', function () { ask('Delete all emails from ' + item.sender); });
        li.appendChild(clear);
      }
      list.appendChild(li);
    });
    bubble.appendChild(list);
  }
  async function diagnose() {
    var status = await timeoutFetch(API, { cache: 'no-store' }, 4500)
      .then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return null; });
    var microphone = navigator.mediaDevices && navigator.mediaDevices.getUserMedia ? 'Microphone access is supported.' : 'Microphone access is unavailable in this browser.';
    if (navigator.permissions && navigator.permissions.query && navigator.mediaDevices) {
      try {
        var permission = await navigator.permissions.query({ name: 'microphone' });
        microphone = { granted: 'Microphone permission is allowed.', denied: 'Microphone permission is blocked.', prompt: 'Microphone permission has not been granted.' }[permission.state] || microphone;
      } catch (e) {}
    }
    return { title: 'Browser diagnostics', items: [
      { title: 'Connection', detail: navigator.onLine ? 'The browser reports it is connected.' : 'The browser reports it is offline.' },
      { title: 'Aiva server', detail: status && status.enabled ? 'The assistant endpoint responded.' : 'The assistant endpoint did not report availability.' },
      { title: 'Microphone', detail: microphone },
      { title: 'Voice', detail: !SR ? (canRecord ? 'This browser has no speech recognition, so voice input uses Aiva’s own speech recogniser.' : 'Voice input is unavailable in this browser.') + (canSpeak ? ' Voice playback is supported.' : ' Voice playback is unavailable.') : canSpeak ? 'Speech recognition and playback are supported.' : 'Speech recognition is supported. Voice playback is unavailable.' }
    ] };
  }
  function navigate(target) {
    if (typeof target !== 'string') return false;
    var id = target.replace(/^\/?#/, '');
    if (SECTIONS.indexOf(id) >= 0) {
      var button = document.querySelector('[data-go="' + id + '"]');
      if (button) {
        button.click();
        close();
        return true;
      }
      if (root.classList.contains('aai-standalone')) {
        location.assign('./#' + id);
        return true;
      }
      return false;
    }
    try {
      var url = new URL(target, 'https://aivatrading.uk/');
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search) return false;
      if (url.hostname === 'app.aivatrading.uk' && url.pathname === '/' && SECTIONS.indexOf(url.hash.slice(1)) >= 0) return navigate(url.hash);
      if (url.hostname !== 'aivatrading.uk' || !/^\/(?:index\.html|shop\.html|company\.html|buying-guide\.html|weather\.html|privacy\.html)?$/.test(url.pathname) || (url.hash && url.hash !== '#enquiry')) return false;
      location.assign(url.href);
      close();
      return true;
    } catch (e) { return false; }
  }

  function scrollDown() { log.scrollTop = log.scrollHeight; }
  function botRow(html, extraCls) {
    var row = el('div', 'aai-msg aai-bot' + (extraCls ? ' ' + extraCls : ''));
    row.appendChild(el('span', 'aai-mini', ICON.spark));
    var bubble = el('div', 'aai-bubble', html);
    bubble.dir = 'auto';
    row.appendChild(bubble);
    log.appendChild(row);
    return bubble;
  }
  function userRow(text, seen) {
    var row = el('div', 'aai-msg aai-user');
    var bubble = el('div', 'aai-bubble');
    bubble.dir = 'auto';
    bubble.textContent = text;
    if (seen && window.AivaSee) bubble.prepend(window.AivaSee.sent(seen.images.slice(0, seen.kind === 'photo' ? 8 : 1)));
    row.appendChild(bubble);
    log.appendChild(row);
  }
  function actionsRow(text, canRegenerate, locale) {
    var row = el('div', 'aai-actions');
    var copy = el('button', '', ICON.copy + '<span>Copy</span>');
    copy.type = 'button';
    copy.addEventListener('click', function () {
      try { navigator.clipboard.writeText(text).then(function () { copy.lastChild.textContent = 'Copied'; setTimeout(function () { copy.lastChild.textContent = 'Copy'; }, 1500); }); } catch (e) {}
    });
    row.appendChild(copy);
    if (canSpeak) {
      var say = el('button', 'aai-speak', ICON_SPEAK + '<span>Listen</span>');
      say.type = 'button';
      say.addEventListener('click', function () { speak(text, say, false, locale); });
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
    (sorani() ? CHIPS_CKB : CHIPS).forEach(function (c) {
      var b = el('button', 'aai-chip');
      b.type = 'button';
      b.textContent = c;
      b.addEventListener('click', function () { ask(b.textContent); });
      wrap.appendChild(b);
    });
    log.appendChild(wrap);
  }
  // Photos, videos, drawings and documents from a Live Voice conversation stay in the chat afterwards.
  function fill(bubble, text) {
    if (!window.AivaLive || !window.AivaLive.isRich(text)) { bubble.innerHTML = render(text); return; }
    if (live) bubble.innerHTML = render(window.AivaLive.tidy(text)); // shown on the Live screen now, in the chat when it closes
    else bubble.replaceChildren(window.AivaLive.rich(text, render));
  }
  function drawAll() {
    log.innerHTML = '';
    botRow(render(sorani() ? WELCOME_CKB : WELCOME));
    if (!messages.length) chips();
    messages.forEach(function (m, i) {
      if (m.role === 'user') userRow(m.content, pictures.get(m));
      else { var row = botRow(''); fill(row, m.content); sourcesRow(row, m.sources); actionsRow(m.content, i === messages.length - 1 && !m.action, m.locale); }
    });
    scrollDown();
  }
  function setBusy(on) {
    busy = on;
    sendBtn.classList.toggle('aai-stop', on);
    sendBtn.innerHTML = on ? ICON.stop : ICON.send;
    sendBtn.setAttribute('aria-label', on ? 'Stop reply' : 'Send message');
    sendBtn.disabled = !on && !canSend();
    if (see) see.disable(on);
    micBtn.disabled = on;
  }
  function grow() { if (!input.value) { input.style.height = ''; return; } input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; input.classList.toggle('aai-scroll', input.scrollHeight > 120); }
  function section() {
    var a = document.querySelector('.panel.active');
    return a && SECTIONS.indexOf(a.id) >= 0 ? a.id : '';
  }
  function setupLanguage() {
    var option = el('option');
    option.value = '';
    option.textContent = 'Use site or browser language';
    languageChoice.appendChild(option);
    LANGUAGES.forEach(function (code) {
      var item = el('option');
      item.value = code;
      try { item.textContent = new Intl.DisplayNames([code], { type: 'language' }).of(code); }
      catch (e) { item.textContent = code; }
      languageChoice.appendChild(item);
    });
    try { languageChoice.value = localStorage.getItem('aiva-assistant-language') || ''; } catch (e) {}
    languageChoice.addEventListener('change', function () {
      cancelListening();
      stopSpeaking();
      try { localStorage.setItem('aiva-assistant-language', languageChoice.value); } catch (e) {}
      if (!messages.length) drawAll(); // the welcome follows the chosen language
    });
  }
  function sorani() { return /^ckb\b/i.test(lang()); }
  function lang() {
    if (languageChoice.value) return languageChoice.value;
    var locale = navigator.language || 'en';
    try { locale = localStorage.getItem('aiva-translate-lang') || locale; } catch (e) {}
    return /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/i.test(locale) ? locale : locale.split('-')[0] || 'en';
  }

  function teamLink() {
    return 'mailto:' + TEAM_EMAIL + '?subject=' + encodeURIComponent('Help request from Aiva AI');
  }

  // Recent turns that always fit the server limits (20 messages, 6,000 chars each, <= 26 KiB UTF-8 JSON),
  // so long or multilingual conversations never exceed the 32 KiB API body limit.
  function keepAccountRequestPrivate(provider) {
    var message = messages[messages.length - 1];
    if (message && message.role === 'user') {
      message.private = true;
      message.accountContext = provider === 'gmail' ? 'Gmail connection' : '';
    }
  }
  function utf8Bytes(str) {
    try { return new TextEncoder().encode(str).length; } catch (e) { return str.length * 3; }
  }
  // The latest message may be a long spoken one; earlier ones are shortened so a request stays quick.
  function trimmed(text, max) {
    text = String(text || '');
    var head = Math.floor(max / 3);
    return text.length <= max ? text : text.slice(0, head) + '\n[…]\n' + text.slice(-(max - head - 5));
  }
  function history() {
    var out = [], totalChars = 0, totalBytes = 0, sentContext = false;
    shown = null;
    for (var i = messages.length - 1; i >= 0 && out.length < 20; i--) {
      var message = messages[i];
      if (message.private && (!message.accountContext || sentContext)) continue;
      var c = message.private ? message.accountContext : trimmed(message.content, out.length ? 6000 : 30000);
      if (message.accountContext) sentContext = true;
      var item = { role: messages[i].role, content: c };
      var bytes = utf8Bytes(JSON.stringify(item)) + 2;
      if (out.length && (totalChars + c.length > 24000 || totalBytes + bytes > 26000)) break;
      totalChars += c.length;
      totalBytes += bytes;
      out.unshift(item);
      // The newest pictures in the last few messages go along, so follow-up questions about them work.
      var seen = !shown && out.length <= (live ? 3 : 7) && pictures.get(messages[i]);
      if (seen) shown = { kind: seen.kind, images: seen.images, sound: seen.sound || '', back: out.length - 1 };
    }
    while (out.length && out[0].role !== 'user') out.shift();
    return out;
  }

  async function stream(bubble) {
    var signal = controller.signal;
    var text = '', failed = null, complete = false;
    var action = null, result = null, sources = null;
    function consume(block) {
      var lines = block.split('\n').filter(function (line) { return line.indexOf('data:') === 0; });
      if (!lines.length) return;
      var ev;
      try { ev = JSON.parse(lines.map(function (line) { return line.slice(5).trim(); }).join('\n')); }
      catch (e) { return; }
      if (!ev || typeof ev !== 'object') return;
      if (typeof ev.delta === 'string') { text += ev.delta; bubble.innerHTML = render(window.AivaLive ? window.AivaLive.tidy(text) : text); scrollDown(); if (live && live.onText && !signal.aborted) live.onText(text); }
      if (ev.action) action = ev.action;
      if (ev.result) result = ev.result;
      if (Array.isArray(ev.sources)) sources = ev.sources;
      if (ev.error) failed = 'server';
      if (ev.done === true) complete = true;
    }
    try {
      var res = await fetch(API, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: signal,
        body: JSON.stringify(Object.assign({ messages: history(), seen: shown || undefined, lang: lang(), section: section(), mode: view.mode || 'auto' }, live ? { voice: true, stopped: live.stopped || undefined } : {}))
      });
      if (!res.ok) {
        var info = {};
        try { info = await res.json(); } catch (e) {}
        return { text: '', error: res.status === 429 ? 'busy' : info.unavailable ? 'unavailable' : 'server' };
      }
      if (!res.body || !res.body.getReader) {
        (await res.text()).replace(/\r\n/g, '\n').split('\n\n').forEach(consume);
      } else {
        var reader = res.body.getReader(), decoder = new TextDecoder(), buffer = '';
        for (;;) {
          var r = await reader.read();
          buffer += (r.done ? decoder.decode() : decoder.decode(r.value, { stream: true })).replace(/\r\n/g, '\n');
          buffer = buffer.replace(/\r\n/g, '\n');
          var i;
          while ((i = buffer.indexOf('\n\n')) >= 0) {
            consume(buffer.slice(0, i));
            buffer = buffer.slice(i + 2);
          }
          if (r.done) { if (buffer) consume(buffer); break; }
        }
      }
    } catch (e) {
      failed = signal.reason === 'timeout' ? 'timeout' : signal.aborted ? 'stopped' : 'network';
    }
    return { text: text, sources: sources, action: complete && !failed ? action : null, result: complete && !failed ? result : null, error: failed || (complete ? null : 'network') };
  }

  var ERRORS = {
    timeout: 'The reply took too long. Try again.',
    network: "I couldn't connect just now. Please check your internet connection and try again.",
    busy: "You've sent a lot of messages in a short time. Please wait a few minutes and try again.",
    unavailable: 'Aiva AI is temporarily unavailable. Our team is happy to help by email.',
    server: 'Something went wrong while I was replying. Please try again, or email our team.'
  };

  async function run(confirmationId) {
    var ok = false;
    setBusy(true);
    controller = new AbortController();
    var locale = speechLang();
    var bubble = botRow('<span class="aai-typing" aria-label="Aiva AI is typing"><i></i><i></i><i></i></span>');
    scrollDown();
    var timeout = setTimeout(function () { if (controller) controller.abort('timeout'); }, 60000);
    var result;
    try {
      if (confirmationId) {
        var confirmed = await accountRequest({ operation: 'confirm', confirmationId: confirmationId }, controller.signal);
        result = { text: confirmed.summary, items: confirmed.items, external: true };
      } else {
        result = await stream(bubble);
        if (!result.error && result.action && result.action.type === 'external') {
          keepAccountRequestPrivate(String(result.action.action).split('.')[0]);
          var payload;
          try { payload = await accountRequest({ operation: 'action', action: result.action.action, args: result.action.args }, controller.signal); } catch (e) {
            // Without a connected account, a YouTube search still opens on YouTube itself.
            var wanted = result.action.action === 'youtube.search' && !controller.signal.aborted && result.action.args && String(result.action.args.query || '').slice(0, 150);
            if (!wanted) throw e;
            payload = { summary: 'Here is your YouTube search. Tap it to watch.', items: [{ title: 'YouTube: ' + wanted, url: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(wanted) }] };
          }
          // After the inbox overview, or when nothing matched, the next message can simply name a sender.
          if (result.action.action === 'gmail.overview' || result.action.action === 'gmail.trash' && !payload.confirmation) {
            var asked = messages[messages.length - 1];
            if (asked && asked.accountContext) asked.accountContext = 'Gmail criteria for trash';
          }
          result = { text: payload.summary, items: payload.items, confirmation: payload.confirmation, external: true };
        } else if (!result.error && result.action && result.action.type === 'connect'
            && Object.prototype.hasOwnProperty.call(PROVIDERS, result.action.provider)) {
          keepAccountRequestPrivate(result.action.provider);
          var status = await accountRequest(null, controller.signal);
          result.connection = status.providers && status.providers[result.action.provider] || {};
          var latest = messages[messages.length - 1];
          if (latest && latest.accountContext && result.connection.connected && /^(trash|archive|search)$/.test(result.action.intent)) {
            latest.accountContext = 'Gmail criteria for ' + result.action.intent;
          }
          result.external = true;
        } else if (!result.error && result.action && result.action.type === 'ads') {
          await loadAds();
          result.text = window.AivaAds.say(result.action.lang);
        }
      }
    } catch (e) {
      var aborted = controller.signal.aborted;
      result = { text: '', detail: !aborted ? e : null, error: aborted ? (controller.signal.reason === 'timeout' ? 'timeout' : 'stopped') : 'server' };
    } finally {
      clearTimeout(timeout);
      controller = null;
    }
    if (!bubble.isConnected) { setBusy(false); return false; }
    var text = typeof result.text === 'string' ? result.text.trim() : '';
    var spoken = '';
    if ((text || result.action || result.result || result.confirmation || result.items) && (!result.error || result.error === 'stopped')) {
      if (result.error === 'stopped') text += ' …';
      var action = !!(result.action || result.result || result.external);
      if (text) {
        if (result.external) { bubble.style.whiteSpace = 'pre-wrap'; bubble.textContent = text; }
        else { fill(bubble, text); sourcesRow(bubble, result.sources); }
        if (!result.external) {
          messages.push({ role: 'assistant', content: text, action: action, locale: locale, sources: result.sources || undefined });
          save();
          actionsRow(text, !action, locale);
        }
        spoken = text;
      } else bubble.replaceChildren();
      // The list comes first, so the question and its buttons are what is on screen after scrolling down.
      if (result.items && result.confirmation) addResult(bubble, { items: result.items });
      if (result.confirmation) {
        showConfirmation(bubble, result.confirmation);
        spoken = result.confirmation.summary || spoken;
      }
      if (result.items && !result.confirmation) addResult(bubble, { items: result.items });
      if (result.result) {
        addResult(bubble, result.result);
        spoken = spoken || result.result.title || '';
      }
      if (result.connection) {
        spoken = showConnectionPrompt(bubble, result.action.provider, result.connection, result.action.intent, false);
      }
      if (result.action && result.action.type === 'diagnose') {
        var diagnosis = await diagnose();
        if (!bubble.isConnected) { setBusy(false); return false; }
        addResult(bubble, diagnosis);
        spoken = diagnosis.title + '. ' + diagnosis.items.map(function (item) { return item.detail; }).join(' ');
      }
      if (result.action && result.action.type === 'ads') bubble.appendChild(window.AivaAds.card(result.action.lang));
      if (result.action && result.action.type === 'navigate') {
        if (!navigate(result.action.target)) bubble.appendChild(el('p')).textContent = 'This destination is unavailable.';
      }
      if (!text && !bubble.childNodes.length) bubble.parentNode.remove();
      clearOldRegenerate(action);
      ok = true;
      if (!root.classList.contains('aai-ok')) setAvailability('ok');
    } else if (result.error === 'stopped') {
      if (confirmationId) bubble.textContent = 'I could not verify whether the confirmed action completed. Check the connected service before submitting it again.';
      else bubble.parentNode.remove();
    } else if (text && (result.error === 'network' || result.error === 'timeout')) {
      bubble.parentNode.classList.add('aai-error');
      bubble.innerHTML = render(text + '\n\n_(Connection interrupted. Tap Try again if you need the rest.)_');
      if (!confirmationId) {
        var latestPartial = messages[messages.length - 1];
        var retryPartial = el('button', 'aai-chip');
        retryPartial.type = 'button';
        retryPartial.textContent = 'Try again';
        retryPartial.addEventListener('click', function () {
          if (busy || messages[messages.length - 1] !== latestPartial) return;
          bubble.parentNode.remove();
          run();
        });
        bubble.appendChild(retryPartial);
      }
      if (result.error === 'network') setAvailability('down');
      ok = true;
    } else {
      var kind = result.error || 'server';
      bubble.parentNode.classList.add('aai-error');
      bubble.replaceChildren();
      var message = el('p');
      var issue = result.detail;
      if (issue && /^(connection_required|reconnect_required|provider_unavailable)$/.test(issue.code)
          && Object.prototype.hasOwnProperty.call(PROVIDERS, issue.provider)) {
        if (issue.code === 'provider_unavailable') connections.open = true;
        spoken = showConnectionPrompt(bubble, issue.provider, { available: issue.code !== 'provider_unavailable' }, '', issue.code === 'reconnect_required');
      } else {
        message.textContent = issue && issue.publicMessage || ERRORS[kind];
        bubble.appendChild(message);
      }
      if (!confirmationId && !issue) {
        var latest = messages[messages.length - 1];
        var retry = el('button', 'aai-chip');
        retry.type = 'button';
        retry.textContent = 'Try again';
        retry.addEventListener('click', function () {
          if (busy || messages[messages.length - 1] !== latest) return;
          bubble.parentNode.remove();
          run();
        });
        bubble.appendChild(retry);
      }
      if (kind === 'unavailable' || kind === 'network') setAvailability('down');
    }
    if (live) live.result = { spoken: spoken, links: result.sources || null, items: result.items || result.result && result.result.items || null, error: ok ? '' : result.error || 'server', message: result.detail && result.detail.publicMessage || '' };
    setBusy(false);
    if (spoken && voiceMode && root.classList.contains('aai-open')) speak(spoken, null, locale);
    scrollDown();
    if (result.action && result.action.type === 'ads' && bubble.isConnected) adsRoom(bubble);
    // The inbox overview starts with the biggest senders: show its top.
    if (result.items && result.items.some(function (item) { return item && item.sender; })) log.scrollTo({ top: log.scrollTop + bubble.getBoundingClientRect().top - log.getBoundingClientRect().top - 8, behavior: 'auto' });
    return ok;
  }
  function clearOldRegenerate(action) {
    var all = log.querySelectorAll('.aai-again');
    for (var i = 0; i < all.length - (action ? 0 : 1); i++) all[i].remove();
  }

  function ask(text) {
    text = String(text || '').trim();
    if (busy || see && see.busy() && !live) return;
    var seen = live ? liveView && liveSeen() : see && see.take();
    if (!text && seen) text = see.question(seen);
    if (!text) return;
    // A typed or dictated goodbye closes the assistant too.
    var goodbye = !live && !seen && window.AivaLive && window.AivaLive.farewell ? window.AivaLive.farewell(text, lang()) : '';
    if (goodbye) {
      input.value = ''; grow(); sendBtn.disabled = !canSend(); userRow(text); fill(botRow(''), goodbye); scrollDown();
      setTimeout(function () { if (!busy && !live && !input.value) { close(); drawAll(); } }, 1600);
      return;
    }
    cancelListening();
    stopSpeaking();
    dismissConfirmation();
    panel.querySelectorAll('.aai-options details[open]').forEach(function (detail) { detail.open = false; });
    clearOldRegenerate(true);
    var c = log.querySelector('.aai-chips');
    if (c) c.remove();
    messages.push({ role: 'user', content: text.slice(0, 60000) });
    if (seen) pictures.set(messages[messages.length - 1], seen);
    userRow(text.slice(0, 60000), seen);
    input.value = '';
    grow();
    run();
  }
  async function regenerate() {
    if (busy || !messages.length || messages[messages.length - 1].role !== 'assistant' || messages[messages.length - 1].action) return;
    var conversation = messages;
    var previous = messages.pop();
    save();
    drawAll();
    var ok = await run();
    if (!ok && messages === conversation) { messages.push(previous); save(); drawAll(); scrollDown(); }
  }

  var lastFocus = null;
  function open() {
    if (root.classList.contains('aai-open')) return;
    lastFocus = document.activeElement;
    root.classList.add('aai-open');
    launch.setAttribute('aria-expanded', 'true');
    if (topBtn) topBtn.setAttribute('aria-expanded', 'true');
    panel.setAttribute('aria-hidden', 'false');
    if (!log.childNodes.length) drawAll();
    grow();
    setTimeout(function () {
      if (!root.classList.contains('aai-open')) return;
      if (window.matchMedia('(min-width:561px)').matches) input.focus();
      else panel.querySelector('.aai-close').focus();
      scrollDown();
    }, 60);
    lockScroll();
    checkAvailability();
    loadSee();
    if (canRecord) loadLive().then(function () { if (!busy && !live && !pendingConfirmation && messages.some(function (m) { return m.role === 'assistant' && window.AivaLive.isRich(m.content); })) drawAll(); }, function () {}); // ready before the first tap, only for people who open the assistant
  }
  function close() {
    sizeBack();
    stopSpeaking();
    voiceMode = false;
    voiceToggle.checked = false;
    if (live) window.AivaLive.close();
    cancelListening();
    root.classList.remove('aai-open');
    launch.setAttribute('aria-expanded', 'false');
    if (topBtn) topBtn.setAttribute('aria-expanded', 'false');
    panel.setAttribute('aria-hidden', 'true');
    lockScroll();
    hideMenu();
    (lastFocus && lastFocus.focus ? lastFocus : (topBtn || launch)).focus();
  }

  // ---------- Window size, drag-resize and text zoom ----------
  var menu = panel.querySelector('.aai-menu');
  var sizer = panel.querySelector('.aai-sizer');
  var zoomOut = panel.querySelector('.aai-zoom-out'), zoomIn = panel.querySelector('.aai-zoom-in');
  var zoomLabel = panel.querySelector('.aai-zoom output');
  var phone = window.matchMedia('(max-width:560px)');
  var previousOverflow = null;
  function lockScroll() {
    var style = document.documentElement.style;
    if (root.classList.contains('aai-open') && view.size === 'full') {
      if (previousOverflow === null) { previousOverflow = style.overflow; style.overflow = 'hidden'; }
    } else if (previousOverflow !== null) {
      if (style.overflow === 'hidden') style.overflow = previousOverflow;
      previousOverflow = null;
    }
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
    dismissConfirmation();
    cancelListening();
    stopSpeaking();
    messages = []; if (see) see.clear(); save(); drawAll(); input.focus();
  });
  panel.querySelector('.aai-mail').addEventListener('click', function () { location.href = teamLink(); });
  panel.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.preventDefault(); if (menu.classList.contains('aai-show')) { hideMenu(); sizer.focus(); } else close(); return; }
    if (e.key === 'Tab') {
      var f = Array.from(panel.querySelectorAll('button:not([disabled]),textarea,a[href],select,input,summary')).filter(function (element) { return element.getClientRects().length > 0; });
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
    if (a.classList.contains('aai-stopads')) { showAds(); return; }
    if (root.classList.contains('aai-standalone')) {
      navigate('#' + (a.dataset.go || ''));
      return;
    }
    if (window.matchMedia('(max-width:800px)').matches || view.size === 'full') setTimeout(close, 0);
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) { if (controller) controller.abort(); return; }
    ask(input.value);
  });
  input.addEventListener('input', function () { grow(); if (!busy) sendBtn.disabled = !canSend(); });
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
      css.rel = 'stylesheet'; css.href = 'aiva-ai.css?v=10';
      document.head.appendChild(css);
    }
    document.body.appendChild(root);
    panel.addEventListener('click', function (e) {
      var mb = e.target.closest('.aai-mode');
      if (mb && MODES[mb.dataset.mode]) {
        view.mode = mb.dataset.mode;
        saveView();
        panel.querySelectorAll('.aai-mode').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.mode === view.mode ? 'true' : 'false'); });
        return;
      }
      var cb = e.target.closest('.aai-code-copy');
      if (cb) {
        var pre = cb.closest('.aai-code') && cb.closest('.aai-code').querySelector('pre code');
        if (pre && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(pre.textContent || '').then(function () {
            cb.textContent = 'Copied';
            setTimeout(function () { cb.textContent = 'Copy'; }, 1500);
          }).catch(function () {});
        }
      }
    });
    if (document.body.hasAttribute('data-aiva-standalone')) {
      root.classList.add('aai-standalone');
      view.size = 'full';
      applyView();
      open();
    } else {
      mountTop();
      placeLauncher();
      window.addEventListener('resize', placeLauncher, { passive: true });
    }
    checkAvailability();
    var params = new URL(location.href);
    if (params.searchParams.has('aiva-ai') || location.hash === '#aiva-ai') open();
    if (params.searchParams.has('aiva_connection')) {
      var provider = PROVIDERS[params.searchParams.get('aiva_provider')] || 'Account';
      var success = params.searchParams.get('aiva_connection') === 'connected';
      var why = {
        denied: ' was not connected because access was not allowed. Tap Connect, choose your account and tap Allow.',
        permission: ' was not connected because the access box was not ticked. Tap Connect and tick every box on Google’s screen.',
        expired: ' sign-in took too long or was used twice. Tap Connect to start again.',
        setup: ' could not be connected: the provider did not accept Aiva’s app details. The Aiva owner needs to check them.',
        api: ' could not be connected: its API is switched off in Aiva’s developer project. The Aiva owner needs to switch it on.'
      }[params.searchParams.get('aiva_reason')];
      connectionStatus = provider + (success ? ' connected.' : why || ' connection was unsuccessful. Try again.');
      ['aiva-ai', 'aiva_connection', 'aiva_provider', 'aiva_reason'].forEach(function (key) { params.searchParams.delete(key); });
      window.history.replaceState(null, '', params.pathname + params.search + params.hash);
      open();
      connections.open = true;
    }
  }
  window.AivaAI = { live: function () { open(); startLive(); }, open: open, close: close, size: function (k) { if (SIZES[k]) { view.size = k; saveView(); applyView(); } }, ask: function (t) { open(); ask(t); } };
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
