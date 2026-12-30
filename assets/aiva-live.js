/* Aiva AI Live Voice: hands-free, two-way spoken conversation for the website assistant (aiva-ai.js opens it).
   Separate from the app's copy in pocket-hub/public so the two products stay independent.
   Hearing   The microphone (echo cancellation, noise suppression, automatic gain) is cut into clips at natural pauses.
             Each clip is recognised while the user is still speaking, so a long message is ready when they stop.
             The words of the clip being spoken are shown about once a second; the finished clip replaces them.
             There is no limit on how long someone can speak.
   Replying  The assistant's reply is read aloud sentence by sentence while the rest is still being written.
   Asking    Fully automatic: Aiva listens, answers and listens again, with no tapping. For noisy places the settings also
             offer "When I tap or say Aiva" (then it listens FOLLOW_MS longer after each answer) and "One question at a
             time". In those two, other talk and noise are discarded, never shown and never answered.
   Barge-in  A tap, or "stop", ends a reply and gives the user time to finish; "bye" closes the assistant. In "Whenever I speak" mode, speaking over Aiva pauses it at once.
   Recovery  Lost microphones, Bluetooth changes, sleeping tabs and dropped connections are retried automatically.
   Audio is never stored. Voice, speed, language and microphone choices are kept on this device. */
(function () {
  'use strict';
  if (window.AivaLive) return;
  var STT = '/api/live-stt', TTS = '/api/live-tts', PREFS = 'aiva-web-live-v1';

  var CLIP_MS = 25000, GAP_MS = 400, EARLY_MS = 160, PEEK_MS = 1000, PEEK_MAX_MS = 12000, FOLLOW_MS = 15000;
  var AudioCtx = window.AudioContext || window.webkitAudioContext;
  var supported = !!(AudioCtx && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  var UA = navigator.userAgent || '';
  var mobile = /Android|iP(hone|ad|od)/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var PRIORITY = ['en', 'ckb', 'ku', 'ar', 'tr', 'fa', 'de', 'fr', 'es', 'zh-CN'];
  var NAMES = { ckb: 'Kurdish Sorani', ku: 'Kurdish Kurmanji', 'zh-CN': 'Chinese', yue: 'Cantonese', iw: 'Hebrew', jw: 'Javanese' };
  var LOCALE = { en: 'en-GB', ckb: 'ckb-IQ', ku: 'ku-TR', ar: 'ar-SA', tr: 'tr-TR', fa: 'fa-IR', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', 'zh-CN': 'zh-CN' };
  var prefs = { lang: 'auto', voice: 'auto', rate: 1, mic: '', barge: 'auto', ask: 'open' };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS) || '{}')); } catch (e) {}
  // Earlier defaults were stored with every other choice, so they are replaced once by today's: a fully automatic conversation.
  if (prefs.v !== 3) { if (prefs.barge === 'on') prefs.barge = 'auto'; prefs.ask = 'open'; prefs.v = 3; }
  if (!(prefs.rate >= 0.7 && prefs.rate <= 1.5)) prefs.rate = 1;
  function savePrefs() { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch (e) {} }
  function base(code) { var c = String(code || ''); return /^zh/i.test(c) ? 'zh-CN' : /^he\b/i.test(c) ? 'iw' : c.toLowerCase().split('-')[0]; }
  function langName(code) {
    if (NAMES[code]) return NAMES[code];
    try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code; } catch (e) { return code; }
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function online(ms) {
    if (navigator.onLine !== false) return Promise.resolve();
    return new Promise(function (r) { var t = setTimeout(go, ms); function go() { clearTimeout(t); window.removeEventListener('online', go); r(); } window.addEventListener('online', go); });
  }

  // ---------- Text helpers ----------
  var MARK = /\[\[\s*(photo|video|draw)\s*:\s*([^\]\n]{2,300})\]\]/gi;
  function spoken(t) {
    return String(t).replace(MARK, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '')
      .replace(/[*_`#>|~]/g, '').replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu, '').replace(/\s+/g, ' ').trim();
  }
  var ABBREV = /(?:\b(?:mr|mrs|ms|dr|st|vs|no|prof|approx|e\.g|i\.e|etc)|\b[a-z])\.$/i;
  // Cuts whole sentences off a growing reply. The first piece may end at a comma, so speech starts sooner.
  function Chunker(emit) {
    var used = 0, fence = false, first = true, said = 0;
    function out(raw) { var t = spoken(raw); if (/[\p{L}\p{N}]/u.test(t)) { first = false; said++; emit(t); } }
    function cutAt(s, end) {
      var re = /[.!?؟…]+["'”’)\]]*(?=\s)|[。！？]+|\n+/g, m;
      while ((m = re.exec(s))) {
        var e = m.index + m[0].length;
        if (m[0] === '.' && (ABBREV.test(s.slice(0, e)) || /^\s*\d+\.$/.test(s.slice(0, e)))) continue;
        if (e >= 2 && (e >= 24 || /[^\x00-\u024f]/.test(s.slice(0, e)) || /\n/.test(m[0]) || first)) return e;
      }
      if (first && s.length > 48) { m = /^[\s\S]{22,}?[,،;:—](?=\s)/.exec(s); if (m) return m[0].length; }
      if (s.length > 200) { var c = Math.max(s.lastIndexOf(', ', 200), s.lastIndexOf('، ', 200), s.lastIndexOf('，', 200)); return (c > 60 ? c : s.lastIndexOf(' ', 200) > 60 ? s.lastIndexOf(' ', 200) : 199) + 1; }
      return end ? s.length : 0;
    }
    return {
      feed: function (full, end) {
        for (;;) {
          var s = full.slice(used);
          if (!s) return;
          var f = s.indexOf('```');
          if (fence) { if (f < 0) { if (end) used = full.length; return; } used += f + 3; fence = false; continue; } // code is shown, not read
          var k = s.indexOf('[['); // a photo, video or drawing: shown, not read
          if (k >= 0 && (f < 0 || k < f)) {
            if (k === 0) { var close = s.indexOf(']]'); if (close < 0) { if (end) used = full.length; return; } used += close + 2; continue; }
            f = k;
          } else if (f === 0) { used += 3; fence = true; continue; }
          var n = cutAt(f > 0 ? s.slice(0, f) : s, end || f > 0);
          if (!n) return;
          out(s.slice(0, n)); used += n;
        }
      },
      count: function () { return said; }
    };
  }
  var WORDS = {
    en: 'the and is are you to of in it that for with this what have can', de: 'der die das und ist nicht ich sie ein eine zu mit auf wie von für', fr: 'le la les et est vous je un une des pour dans que pas avec il',
    es: 'el la los que es una por para con está cómo qué en y del se', tr: 've bir bu için ile değil çok nasıl var ben siz da olarak mı', ku: 'ez tu û li ji bi di ku ne e ye min hûn em çi bo', it: 'il che di è un per non con sono una come della', pt: 'o que não é um uma para com você os em do da', nl: 'het een en is niet van ik dat je te voor met'
  };
  // Which voice should read this sentence: script first, then common words, then the language in use.
  function detect(text, current) {
    var t = ' ' + String(text).toLowerCase() + ' ';
    if (/[\u0600-\u06ff]/.test(t)) return /[ڕڵێۆڤ]|ە/.test(t) && current !== 'ug' ? 'ckb' : /[ٹڈڑےں]/.test(t) ? 'ur' : /[پچژگکی]/.test(t) ? (current === 'ur' ? 'ur' : 'fa') : /^(fa|ur|ckb)$/.test(current) ? current : 'ar';
    if (/[\u3040-\u30ff]/.test(t)) return 'ja';
    if (/[\uac00-\ud7af]/.test(t)) return 'ko';
    if (/[\u4e00-\u9fff]/.test(t)) return /^(ja|yue)$/.test(current) ? current : 'zh-CN';
    if (/[\u0400-\u04ff]/.test(t)) return /^(uk|bg|sr|mk|be|kk|mn|tg|ky)$/.test(current) ? current : /[іїєґ]/.test(t) ? 'uk' : 'ru';
    if (/[\u0900-\u097f]/.test(t)) return /^(mr|ne)$/.test(current) ? current : 'hi';
    if (/[^\x00-\u024f\u1e00-\u1eff\u2000-\u20cf]/.test(t.replace(/[\s\d]/g, ''))) return current || 'en';
    var words = t.split(/[^\p{L}]+/u), best = '', top = 0, mine = 0;
    Object.keys(WORDS).forEach(function (l) {
      var set = WORDS[l].split(' '), n = words.filter(function (w) { return w && set.indexOf(w) >= 0; }).length;
      if (l === 'tr' && /[ğışİ]/.test(text)) n += 2;
      if (l === 'ku' && /[êû]/.test(text)) n += 2;
      if (l === 'de' && /[äöüß]/.test(text) && !/[ğış]/.test(text)) n += 1;
      if (l === 'es' && /[ñ¿¡]/.test(text)) n += 2;
      if (l === current) mine = n;
      if (n > top) { top = n; best = l; }
    });
    if (top >= 2 && top > mine) return best;
    return current && !/^(ar|fa|ur|ckb|ja|ko|zh-CN|yue|ru|uk|hi)$/.test(current) ? current : best || 'en';
  }
  // How long a silence ends the turn: short after a finished sentence, longer when the thought sounds unfinished.
  function patience(text) {
    var t = text.trim(), open = t.replace(/[.。]$/, ''); // the recogniser ends every clip with a full stop
    if (/(?:\b(?:and|or|but|so|because|if|that|the|a|an|to|of|with|for|um|uh|er|about|from|in|on|my|is|are|und|oder|et|ou|mais|y|pero|ve|ama)|(?:^|\s)(?:و|وە|یان|بەڵام|چونکە|کە|ئەگەر|بۆ|لە|بە|لەگەڵ|أو|او|لكن|لأن|إذا|في|من|على|که|اما|چون|اگر|از|با)|[,،，…]|\.\.)$/i.test(open)) return 2400;
    return /[?؟？]$/.test(t) ? 650 : /[.!。！]$/.test(t) ? 850 : 1200;
  }
  var GHOST = /^(?:you|bye|thanks? (?:you )?for watching|please subscribe|subtitles by .*|sous-titr.*|untertitel.*|altyaz.*|ترجمة .*|字幕.*|请不吝.*|[^\p{L}\p{N}]*)[.!。]*$/iu;

  // Removes Aiva's own words, picked up by the microphone, from what was heard. `own` is what Aiva has just said aloud.
  // Returns '' when nothing else was said.
  function withoutEcho(heard, own) {
    function split(t) { return String(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean); }
    var mine = split(heard), said = split(own), line = ' ' + said.join(' ') + ' ', n = mine.length;
    if (!n || !said.length) return heard;
    if (n < 3) return line.indexOf(' ' + mine.join(' ') + ' ') >= 0 ? '' : heard;
    if (mine.filter(function (w) { return said.indexOf(w) >= 0; }).length / n > 0.75) return '';
    for (var k = n - 1; k >= 4; k--) { // Aiva's last words, then the user's
      if (line.indexOf(' ' + mine.slice(0, k).join(' ') + ' ') < 0) continue;
      var re = /[\p{L}\p{N}]+/gu, m;
      for (var i = 0; i <= k; i++) m = re.exec(heard);
      return m ? heard.slice(m.index) : heard;
    }
    return heard;
  }

  var NOD = /^(?:m+h?m*|mm-?hmm?|uh-?huh|a?ha|h?m+|yeah|yep|yes|ok(?:ay)?|right|sure|wow|nice|cool|great|really|i see|good|haha|ja|oui|sí|evet|tamam|erê|نعم|آره|بله|باشه|بەڵێ|باشە|嗯|好的?|对)(?:[ ,.!?]+(?:yeah|yes|ok(?:ay)?|right|sure))*[.!?。,…\s]*$/i;

  // Calling Aiva: its name first ("Aiva, what time is it?") or, after a comma, last. Recognisers spell the name in many ways.
  var CALLED = '(?:a[iy]va|aiwa|eiva|ayva|iva|ava|eva|ئا?ەیڤا|ئایڤا|ئایفا|آیوا|آیفا|[أإا]يفا|айва|艾娃)';
  var CALL_FIRST = new RegExp('^[^\\p{L}\\p{N}]*(?:(?:hey|hi|hello|ok|okay|oh)[\\s,.!]+)?' + CALLED + '(?![\\p{L}\\p{N}\'’])[\\s,.!?:;،。，！–—-]*', 'iu');
  var CALL_LAST = new RegExp('[,،，]\\s*' + CALLED + '\\s*[.!?؟。]*$', 'iu');
  // The question put to Aiva, '' when only its name was said, or null when it was not spoken to.
  function called(text) {
    var t = String(text).trim();
    if (CALL_FIRST.test(t)) return t.replace(CALL_FIRST, '').trim();
    return CALL_LAST.test(t) ? t.replace(CALL_LAST, '').trim() : null;
  }
  // "Stop", "wait", "let me talk"… and "bye", in the languages people speak to Aiva most. Whole sentences only, so
  // "Stop at Rome" or "How do I say goodbye?" are ordinary questions.
  var HUSH = '(?:stop|wait|hold on|hang on|be quiet|quiet|shut up|enough|cancel|(?:just )?(?:a|one) (?:second|sec|moment|minute)|let me (?:talk|speak|finish)(?: please)?|let me finish my sentence'
    + '|بوەستە|ڕاوەستە|راوەستە|وەستە|بەسە|بێدەنگ(?: بە)?|لێم گەڕێ|با قسە بکەم|raweste|bisekine|bes e|توقفي?|قف|اسكتي?|كفى|انتظري?|لحظة|بس|صبر کن|بس کن|ساکت|وایسا|dur|bekle|yeter|sus|stopp|warte|halt|arrête|attends|stoppe|para|espera|detente|basta|стоп|подожди|停|等一下)';
  var STOP = new RegExp('^(?:(?:please|ok(?:ay)?|no|aiva|تکایە)[\\s,،]+)*' + HUSH + '(?:[\\s,،.!]+(?:it|that|talking|please|now|there|aiva|تکایە|ئایڤا|من فضلك|lütfen|bitte|' + HUSH + '))*[.!,،。\\s]*$', 'iu');
  // "Stop, what about trains?": the rest is what the user wants to say. Needs a pause after the word.
  var STOP_THEN = new RegExp('^(?:(?:please|ok(?:ay)?|no|aiva)[\\s,،]+)*' + HUSH + '(?:[\\s,،]+(?:please|aiva|تکایە))*\\s*[.,!،。]+\\s*(?=[\\p{L}\\p{N}])', 'iu');
  var BYE = new RegExp('^(?:(?:ok(?:ay)?|alright|all right|right|great|thanks|thank you(?: (?:so|very) much)?|that[\'’]?s (?:all|it|everything)|well|aiva|باشە|زۆر سوپاس|سوپاس|شكرا|tamam|teşekkürler|danke|merci|gracias)[\\s,،.!]+)*'
    + '(?:(?:good)?[- ]?bye(?:[- ]?bye)?|see you(?: (?:later|soon|tomorrow|next time))?|talk to you (?:later|soon|tomorrow)|good ?night|that[\'’]?s all for (?:now|today)|close yourself|end (?:the |this )?(?:chat|call|conversation)'
    + '|خوات لەگەڵ(?: بێت)?|خواحافیز|خوا حافیز|خودا حافیز|ماڵئاوا|ماڵ ئاوا|بای(?:[\\s-]?بای)?|شەو باش|شەوت باش|bi xatirê te|oxir be|مع السلامة|إلى اللقاء|الى اللقاء|وداعا|وداعاً|باي(?:[\\s-]?باي)?|تصبح على خير|خداحافظ|شب بخیر|hoşça ?kal|görüşürüz|güle güle|bay bay|iyi geceler|tschüss|auf wiedersehen|gute nacht|au revoir|à bientôt|bonne nuit|adi[oó]s|hasta luego|chao|ciao|пока|до свидания|再见|拜拜)'
    + '(?:[\\s,،.!]+(?:aiva|ئایڤا|ئەیڤا|for now|now|then|everyone|thanks|thank you|see you(?: (?:later|soon|tomorrow))?|(?:good)?bye|سوپاس))*[.!,،。\\s]*$', 'iu');
  var FAREWELL = { en: 'Goodbye! Talk to you soon.', ckb: 'خوات لەگەڵ! بەم زووانە قسە دەکەینەوە.', ku: 'Bi xatirê te!', ar: 'مع السلامة! إلى اللقاء.', fa: 'خداحافظ! به امید دیدار.', tr: 'Hoşça kal! Görüşürüz.', de: 'Tschüss! Bis bald.', fr: 'Au revoir ! À bientôt.', es: '¡Adiós! Hasta pronto.' };
  // What Aiva says back when the user says goodbye, or '' when they have not.
  function farewell(text, lang) { var t = String(text || '').trim(); return t.length < 80 && BYE.test(t) ? FAREWELL[detect(t, base(lang || '') || 'en')] || FAREWELL.en : ''; }
  // Recognisers write these when nobody spoke. A thank-you on its own needs no answer either.
  var THANKS = /^(?:(?:ok(?:ay)?[\s,]+)?(?:thank you|thanks)(?: (?:very much|so much|a lot|for (?:that|this|watching|listening)))*[\s.,!]*)+$/i;

  // ---------- Hearing ----------
  // iPhone and iPad: one steady audio mode for the whole conversation, so the volume does not change between turns.
  function audioSession(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) {} }
  var ctx = null;
  function audioContext() {
    if (!ctx || ctx.state === 'closed') { try { ctx = new AudioCtx({ latencyHint: 'interactive' }); } catch (e) { ctx = new AudioCtx(); } }
    if (ctx.state !== 'running' && ctx.resume) ctx.resume().catch(function () {});
    return ctx;
  }
  var WORKLET = "registerProcessor('aiva-mic',class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1024);this.n=0}process(i){const c=i[0]&&i[0][0];if(c)for(let k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n===1024){this.port.postMessage(this.b.slice(0));this.n=0}}return true}})";
  var workletReady = typeof WeakMap === 'function' ? new WeakMap() : null;
  function loadWorklet(c) {
    if (!c.audioWorklet || !window.AudioWorkletNode || !workletReady) return Promise.reject(new Error('no worklet'));
    if (!workletReady.has(c)) {
      var url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      workletReady.set(c, c.audioWorklet.addModule(url));
    }
    return workletReady.get(c);
  }
  function wav(frames, length, hz) {
    hz = hz || 16000;
    var buffer = new ArrayBuffer(44 + length * 2), v = new DataView(buffer), at = 44;
    function w(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    w(0, 'RIFF'); v.setUint32(4, 36 + length * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, hz, true); v.setUint32(28, hz * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, length * 2, true);
    frames.forEach(function (f) { for (var i = 0; i < f.length; i++, at += 2) { var x = Math.max(-1, Math.min(1, f[i])); v.setInt16(at, x < 0 ? x * 0x8000 : x * 0x7fff, true); } });
    return new Blob([buffer], { type: 'audio/wav' });
  }
  function micMessage(err) {
    var n = err && err.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'Microphone access is blocked. Allow the microphone for Aiva in your browser or phone settings, then try again.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No microphone was found. Connect one and try again.';
    return 'The microphone could not start. Close other apps that use it, then try again.';
  }

  /* Listens until stopped. Options: lang(), prefer(), playing(), quietMs, waitMs, once, fast; callbacks: onLevel,
     onSpeech, onPartial, onTurn(text, {lang, endedAt}), onState('ok'|'reconnecting'), onFail(message). */
  function Ear(o) {
    var stream = null, source = null, filter = null, node = null, dead = false, muted = false, held = false, generation = 0;
    var rate = 48000, carry = [], lastFrame = 0, watchdog = null, retry = 0, opening = false;
    var recent = [], pre = [], preMs = 0, run = 0, echo = 0, calm = 0, risen = 0;
    var speaking = false, open = false, firm = false, clip = [], clipLen = 0, clipVoiced = 0, quiet = 0, silence = 0, turnMs = 0, idle = 0;
    var parts = [], early = null, lang = '', endedAt = 0, finishing = false, turnId = 0, failed = false, unclear = false, peek = null, peeked = 0, overlap = false, playedAt = 0, deaf = false, sure = false;
    var fast = o.fast ? Fast(o) : null;

    function wanted() { return !o.wanted || o.wanted(); } // speech that may be answered is recognised faster and shown live
    function noPeek() { if (peek) peek.abort(); peek = null; peeked = 0; }
    // Shows the words so far while the user is still speaking. A guess for the screen only: never sent, never retried.
    function look() {
      var mine = peek = new AbortController(), id = turnId, timer = setTimeout(function () { mine.abort(); }, 4000);
      peeked = clipLen;
      fetch(sttUrl(o.lang(), o.prefer ? o.prefer() : '') + '&peek=1', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav(clip, clipLen), cache: 'no-store', signal: mine.signal })
        .then(function (r) { return r.ok ? r.json() : {}; }).then(function (d) {
          var t = String(d.text || '').trim();
          if (peek === mine && id === turnId && !dead && t && !GHOST.test(t) && o.onPartial) o.onPartial((text() + ' ' + t).trim());
        }).catch(function () {}).finally(function () { clearTimeout(timer); if (peek === mine) peek = null; });
    }
    function resetTurn() {
      noPeek();
      turnId++; speaking = false; open = false; clip = []; clipLen = 0; clipVoiced = 0; quiet = 0; silence = 0; turnMs = 0; idle = 0; run = 0;
      parts = []; early = null; lang = ''; finishing = false; failed = false; unclear = false; pre = []; preMs = 0;
    }
    function pending() { return parts.some(function (p) { return p.sent && !p.done; }); }
    function text() { return parts.map(function (p) { return p.text; }).filter(Boolean).join(' '); }

    async function recognise(part, id) {
      part.sent = true;
      try {
        var out = await transcribe(part.blob, o.lang(), o.prefer ? o.prefer() : '', function (s) { if (!dead && id === turnId) o.onState && o.onState(s); }, wanted());
        if (id !== turnId || part.dropped) return;
        var t = String(out.text || '').trim();
        if (out.doubt || GHOST.test(t) && part.voiced < (BYE.test(t) ? 280 : 1200)) t = ''; // noise that merely resembles words
        part.text = t;
        if (t && out.language) lang = out.language;
        if (out.unclear || out.doubt) unclear = true;
      } catch (e) {
        if (id !== turnId || part.dropped) return;
        failed = e && e.message || true;
      }
      part.done = true; part.blob = null;
      if (parts.indexOf(part) < 0) return; // early: used once the pause is confirmed
      if (part.text) o.onPartial && o.onPartial(text());
      settle();
    }
    function take() { return { blob: wav(clip, clipLen), text: '', voiced: clipVoiced, sent: false, done: false }; }
    function cut() {
      noPeek();
      if (early) { parts.push(early); if (early.text) o.onPartial && o.onPartial(text()); early = null; }
      else if (clipVoiced >= 140) {
        var part = take();
        parts.push(part);
        if (!fast || !fast.alive()) recognise(part, turnId);
      }
      clip = []; clipLen = 0; clipVoiced = 0;
    }
    function settle() {
      if (!open || speaking && !finishing || pending()) return;
      var heard = fast && fast.alive() ? fast.text() : '';
      if (fast && heard) { parts = [{ text: heard, sent: true }]; lang = base(o.lang()); }
      else if (parts.some(function (p) { return !p.sent; })) { parts.forEach(function (p) { if (!p.sent) recognise(p, turnId); }); return; }
      var t = text(), problem = failed;
      if (!finishing && silence < (t ? Math.max(o.quietMs || 0, o.least ? o.least() : 0, patience(t) * (turnMs < 15000 ? 1 : /[?؟？]\s*$/.test(t) ? 1.6 : 3)) : Math.min(o.quietMs || 600, 600))) return;
      var meta = { lang: lang, endedAt: endedAt, failed: problem, unclear: unclear, overlap: overlap };
      resetTurn();
      if (fast) fast.reset();
      o.onTurn(t, meta);
    }
    /* On a phone's own loudspeaker, while Aiva talks: only a short call such as "stop" or "bye" that is clearly louder than
       what is left of Aiva's voice is recognised, a few times per reply at most. Nothing else is kept or answered. */
    var command = null, before = [], tries = 0, leak = 0;
    function listenForCommand(f) {
      if (!o.onCommand) return;
      var ms = f.length / 16, sum = 0; for (var i = 0; i < f.length; i++) sum += f[i] * f[i];
      var level = Math.sqrt(sum / f.length), loud = level > Math.max(0.018, leak * 2.5);
      if (!command) {
        leak = leak ? leak + (level - leak) * (loud ? 0.01 : 0.08) : Math.min(level, 0.05);
        before.push(f); if (before.length > 8) before.shift();
        if (loud) command = { clip: before, voiced: 0, quiet: 0 }; else return;
        before = [];
      } else command.clip.push(f);
      if (loud) { command.voiced += ms; command.quiet = 0; } else command.quiet += ms;
      var c = command, length = c.clip.reduce(function (n, x) { return n + x.length; }, 0);
      if (length > 16000 * 4) { command.long = true; command.clip = []; }
      if (c.quiet < 380) return;
      command = null;
      if (c.long || c.voiced < 180 || tries >= 6) return;
      tries++;
      transcribe(wav(c.clip, length), o.lang(), o.prefer ? o.prefer() : '', null, true).then(function (out) { if (!dead && !out.doubt && out.text) o.onCommand(String(out.text).trim(), out.language); }, function () {});
    }
    function frame(f) {
      if (dead || muted || held) return;
      // On a phone's own loudspeaker nothing is listened to while Aiva talks, so it can never hear and answer itself.
      if (o.deaf && o.deaf()) { playedAt = Date.now(); if (!deaf) { deaf = true; resetTurn(); command = null; tries = 0; leak = 0; } listenForCommand(f); o.onLevel && o.onLevel(0); return; }
      if (deaf) { deaf = false; recent = []; echo = 0; carry = []; if (fast) fast.reset(); }
      var ms = f.length / 16, sum = 0, i;
      for (i = 0; i < f.length; i++) sum += f[i] * f[i];
      var level = Math.sqrt(sum / f.length);
      o.onLevel && o.onLevel(level);
      recent.push(level); if (recent.length > 60) recent.shift();
      var floor = Math.min.apply(null, recent), playing = !!(o.playing && o.playing());
      if (playing) playedAt = Date.now();
      var bar = Math.max(0.005, Math.min(floor, 0.03) * 2.6 + 0.0015);
      // While Aiva speaks, what is left of its own voice after echo cancellation sets a higher bar.
      if (playing) { bar = Math.max(bar * 1.7, echo * 2.2); if (!speaking) { var pace = level > bar ? 0.015 : 0.1; echo = echo ? echo * (1 - pace) + level * pace : Math.min(level, 0.05); } } else echo = 0;
      var loud = level > bar;
      if (!loud) calm = echo;
      run = loud ? run + ms : Math.max(0, run - ms * 0.7);
      if (open) { turnMs += ms; idle = 0; } else idle += ms;
      if (!speaking) {
        pre.push(f); preMs += ms;
        while (preMs > 600 && pre.length > 1) preMs -= pre.shift().length / 16;
        if (run >= (playing && !open ? 230 : 90)) {
          // Until proved otherwise this is the user, not Aiva's echo, so their voice must not raise the bar.
          if (playing) { risen = Math.max(risen, echo); echo = calm; }
          var started = !open;
          speaking = open = true; firm = false; if (started) sure = false; quiet = 0; silence = 0;
          clip = pre; clipLen = pre.reduce(function (n, x) { return n + x.length; }, 0); clipVoiced = run; pre = []; preMs = 0;
          if (started) { turnMs = clipLen / 16; overlap = Date.now() - playedAt < 900; } // may be Aiva's own voice, or its last words
          o.onSpeech && o.onSpeech(started);
        } else if (open) { silence += ms; settle(); }
        else if (o.waitMs && idle > o.waitMs) { resetTurn(); o.onTurn('', { failed: false }); return; }
      } else {
        clip.push(f); clipLen += f.length;
        if (!sure && clipVoiced > 260) { sure = true; o.onSure && o.onSure(); }
        if (!firm && clipVoiced > (overlap ? 900 : 650)) { firm = true; o.onFirm && o.onFirm(); }
        if (loud) { clipVoiced += ms; quiet = 0; endedAt = Date.now(); if (early) { early.dropped = true; early = null; } } else quiet += ms;
        // Recognition starts as soon as the voice falls quiet; if the speaker carries on, that early copy is discarded.
        if (!early && quiet >= EARLY_MS && clipVoiced >= 140 && !(fast && fast.alive())) { if (peek) { peek.abort(); peek = null; } early = take(); recognise(early, turnId); }
        else if (o.onPartial && wanted() && !early && !peek && !quiet && !(fast && fast.alive()) && clipVoiced >= 500 && clipLen - peeked >= PEEK_MS * 16 && clipLen <= PEEK_MAX_MS * 16) look();
        if (quiet >= GAP_MS) { speaking = false; run = 0; silence = quiet; cut(); settle(); }
        else if (clipLen / 16 > CLIP_MS + (quiet > 120 ? 0 : 5000)) cut();
      }
    }
    // What was heard turned out to be Aiva's own voice or noise: that level is expected from now on.
    function wasEcho() { echo = Math.min(0.05, Math.max(echo, risen) * 1.2); risen = 0; }
    function finish() {
      if (!open) { if (o.once) { resetTurn(); o.onTurn('', { failed: false }); } return; }
      finishing = true; speaking = false; cut(); settle();
    }
    function resample(input) {
      if (rate === 16000) { frame(input); return; }
      var data = input, step = rate / 16000;
      if (carry.length) { data = new Float32Array(carry.length + input.length); data.set(carry); data.set(input, carry.length); }
      var n = Math.floor(data.length / step), out = new Float32Array(n);
      for (var i = 0; i < n; i++) {
        var a = Math.floor(i * step), b = Math.min(data.length, Math.max(a + 1, Math.floor((i + 1) * step))), sum = 0;
        for (var j = a; j < b; j++) sum += data[j];
        out[i] = sum / (b - a);
      }
      carry = data.slice(Math.floor(n * step));
      frame(out);
    }
    function onAudio(data) { lastFrame = Date.now(); retry = 0; resample(data); }
    function release() {
      generation++;
      if (node) { if (node.port) node.port.onmessage = null; node.onaudioprocess = null; try { node.disconnect(); } catch (e) {} }
      [source, filter].forEach(function (n) { if (n) try { n.disconnect(); } catch (e) {} });
      if (stream) stream.getTracks().forEach(function (t) { t.onended = null; t.stop(); });
      if (fast) fast.stop();
      stream = source = filter = node = null; carry = []; recent = [];
    }
    async function connect() {
      var mine = ++generation, c = audioContext();
      var want = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
      if (prefs.mic) want.deviceId = { exact: prefs.mic };
      var s;
      try { s = await navigator.mediaDevices.getUserMedia({ audio: want }); }
      catch (e) {
        if (!prefs.mic || e.name === 'NotAllowedError') throw e;
        delete want.deviceId; // the chosen microphone (for example AirPods) is gone: use the current one
        s = await navigator.mediaDevices.getUserMedia({ audio: want });
      }
      if (dead || held || mine !== generation) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s;
      if (c.state !== 'running') await Promise.race([c.resume().catch(function () {}), wait(1500)]);
      rate = c.sampleRate;
      source = c.createMediaStreamSource(s);
      filter = c.createBiquadFilter(); filter.type = 'highpass'; filter.frequency.value = 90; // rumble, wind, handling noise
      source.connect(filter);
      var made = null;
      try { await loadWorklet(c); made = new window.AudioWorkletNode(c, 'aiva-mic', { numberOfOutputs: 1 }); }
      catch (e) { made = null; }
      if (dead || held || mine !== generation) return;
      if (made) { node = made; node.port.onmessage = function (e) { onAudio(e.data); }; }
      else { node = c.createScriptProcessor(2048, 1, 1); node.onaudioprocess = function (e) { onAudio(new Float32Array(e.inputBuffer.getChannelData(0))); }; }
      filter.connect(node); node.connect(c.destination); // silent: nothing is written to the output
      lastFrame = Date.now();
      s.getAudioTracks()[0].onended = function () { recover(); };
      if (muted) s.getAudioTracks().forEach(function (t) { t.enabled = false; });
      if (fast) fast.start(s.getAudioTracks()[0]);
    }
    async function recover() {
      if (dead || held || opening) return;
      opening = true;
      release();
      o.onState && o.onState('reconnecting');
      for (;;) {
        await wait([200, 800, 1500, 3000, 5000, 8000][Math.min(retry, 5)]);
        if (dead || held) { opening = false; return; }
        if (document.hidden) { opening = false; return; } // retried when the page is visible again
        try { await connect(); opening = false; o.onState && o.onState('ok'); return; }
        catch (e) {
          if (++retry > 6 || e.name === 'NotAllowedError') { opening = false; o.onFail(micMessage(e)); return; }
        }
      }
    }
    function check() {
      if (dead || held || opening || document.hidden) return;
      if (ctx && ctx.state !== 'running') audioContext();
      if (Date.now() - lastFrame > 3500) recover();
    }
    function visible() { if (!document.hidden) { audioContext(); lastFrame = Math.max(lastFrame, Date.now() - 2000); setTimeout(check, 1800); } }
    return {
      start: async function () {
        opening = true;
        try { await connect(); } finally { opening = false; }
        if (dead) return;
        watchdog = setInterval(check, 1500);
        document.addEventListener('visibilitychange', visible);
      },
      wasEcho: wasEcho, finish: finish,
      busy: function () { return finishing || pending(); },
      speaking: function () { return open; },
      drop: function () { resetTurn(); if (fast) fast.reset(); },
      mute: function (on) { muted = on; if (stream) stream.getAudioTracks().forEach(function (t) { t.enabled = !on; }); resetTurn(); lastFrame = Date.now(); if (fast) { if (on) fast.stop(); else if (stream) fast.start(stream.getAudioTracks()[0]); } },
      hold: async function () { held = true; resetTurn(); release(); },
      resume: async function () { held = false; retry = 0; resetTurn(); await connect(); },
      reopen: function () { recover(); },
      track: function () { return stream && stream.getAudioTracks()[0]; },
      close: function () { dead = true; clearInterval(watchdog); document.removeEventListener('visibilitychange', visible); release(); resetTurn(); }
    };
  }
  /* Desktop Chrome with a chosen language: the browser recognises words as they are spoken, from the same cleaned
     microphone track. Anything it misses is recognised by Aiva from the recorded clips. */
  function Fast(o) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition, rec = null, track = null, fin = '', cur = '', ok = false, stops = [], broken = false;
    function text() { return (fin + ' ' + cur).replace(/\s+/g, ' ').trim(); }
    function begin() {
      if (!track || broken) return;
      var r = new SR(); rec = r;
      r.lang = LOCALE[o.lang()] || o.lang(); r.continuous = true; r.interimResults = true;
      r.onresult = function (e) {
        if (rec !== r) return;
        ok = true; var a = '', b = '';
        for (var i = 0; i < e.results.length; i++) { var t = e.results[i][0].transcript; if (e.results[i].isFinal) a += ' ' + t; else b += ' ' + t; }
        r.done = a; cur = a + b; o.onPartial && o.onPartial(text());
      };
      r.onerror = function (e) { if (rec === r && !/^(no-speech|aborted)$/.test(e.error)) { broken = true; ok = false; } };
      r.onend = function () {
        if (rec !== r) return;
        rec = null; fin = text(); cur = '';
        var now = Date.now(); stops = stops.filter(function (t) { return now - t < 10000; }); stops.push(now);
        if (stops.length > 8) broken = true; else setTimeout(begin, 80);
      };
      try { r.start(track); } catch (e) { broken = true; rec = null; }
    }
    return {
      start: function (t) { track = t; if (!rec) begin(); },
      stop: function () { track = null; var r = rec; rec = null; fin = cur = ''; if (r) try { r.abort(); } catch (e) {} },
      reset: function () { var t = track; this.stop(); track = t; begin(); },
      text: text, alive: function () { return ok && !broken; }
    };
  }
  // Recognition usually takes about a second. When it stalls, a second request is sent and the first good answer wins.
  function race(ask) {
    return new Promise(function (resolve, reject) {
      var waiting = 1, timer = setTimeout(again, 2600); // the server has its own backup for a stalled recogniser
      function again() { waiting++; go(); }
      function done(r, e) {
        waiting--;
        if (r && r.ok || waiting <= 0) { clearTimeout(timer); if (r) resolve(r); else reject(e); }
      }
      function go() { ask().then(function (r) { done(r); }, function (e) { done(null, e); }); }
      go();
    });
  }
  function sttUrl(lang, prefer) { return STT + '?lang=' + encodeURIComponent(lang || 'auto') + (prefer && (!lang || lang === 'auto') ? '&prefer=' + encodeURIComponent(prefer) : ''); }
  async function transcribe(blob, lang, prefer, state, rush) {
    var url = sttUrl(lang, prefer) + '&live=1' + (rush ? '&rush=1' : '');
    var last = null;
    for (var i = 0; i < 4; i++) {
      if (i) { state && state('reconnecting'); await wait([0, 400, 1200, 3000][i]); await online(20000); }
      var abort = new AbortController(), timer = setTimeout(function () { abort.abort(); }, 20000), r = null;
      try { r = await race(function () { return fetch(url, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: blob, cache: 'no-store', signal: abort.signal }); }); }
      catch (e) { last = new Error('Aiva could not reach its speech service. Check your connection.'); }
      clearTimeout(timer);
      if (!r) continue;
      var d = await r.json().catch(function () { return {}; });
      if (r.ok) { if (i && state) state('ok'); return d; }
      if (d.code === 'daily-limit') { if (state) state('ok'); throw new Error(d.error); }
      if (r.status === 400 && lang && lang !== 'auto') throw new Error('Aiva cannot recognise spoken ' + langName(lang) + ' yet.');
      last = new Error(r.status === 503 ? 'Voice input is not switched on for Aiva yet.' : 'Aiva’s speech service is busy.');
      if (r.status < 500 && r.status !== 429) throw last;
      if (r.status === 503) throw last;
    }
    throw last;
  }

  // ---------- Speaking ----------
  var info = null, infoAsked = null;
  function voiceInfo() {
    if (!infoAsked) {
      infoAsked = Promise.all([TTS, STT].map(function (u) { return fetch(u + '?info=1').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }); }))
        .then(function (r) { info = { voices: r[0].voices || [], live: r[0].live || [], hears: r[1].languages || [] }; if (!info.voices.length) infoAsked = null; return info; });
    }
    return infoAsked;
  }
  // The first question used to wait while each service woke up. Opening Live Voice wakes them, with a moment of silence.
  function warm() {
    fetch(STT + '?live=1&warm=1&lang=en', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav([new Float32Array(4800)], 4800), cache: 'no-store' }).catch(function () {});
    fetch('/api/aiva-ai', { cache: 'no-store' }).catch(function () {});
    fetch(TTS + '?lang=en&voice=british&text=Hello.').catch(function () {});
  }
  function deviceVoices(lang) {
    var s = window.speechSynthesis;
    if (!s) return [];
    return s.getVoices().filter(function (v) { return base(String(v.lang).replace('_', '-')) === lang; });
  }
  function voiceScore(v) {
    var n = v.name || '', s = 0;
    if (/natural|neural/i.test(n)) s += 60; if (/premium|enhanced|siri/i.test(n)) s += 45; if (/google/i.test(n)) s += 30;
    if (/compact|eloquence|espeak|albert|bells|boing|bubbles|jester|organ|trinoids|whisper|wobble|zarvox|fred|ralph|junior|kathy/i.test(n)) s -= 60;
    if (/en[-_]GB/i.test(v.lang)) s += 25;
    return s;
  }
  function bestDevice(lang) { return deviceVoices(lang).sort(function (a, b) { return voiceScore(b) - voiceScore(a); })[0] || null; }
  // One silent sound inside the tap lets phones play every later reply without another tap.
  var SILENCE = 'data:audio/wav;base64,UklGRkQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';

  // Where the voice starts and ends in a clip. Each clip arrives with about a quarter of a second of silence at both ends,
  // which delays the first word and leaves a halting gap between sentences.
  function edges(d, hz) {
    var a = 0, b = d.length - 1;
    while (a < d.length && Math.abs(d[a]) < 0.008) a++;
    if (a === d.length) return null;
    while (b > a && Math.abs(d[b]) < 0.008) b--;
    return [Math.max(0, a - Math.round(hz * 0.02)), Math.min(d.length, b + Math.round(hz * 0.11))];
  }
  // Phones play quietly while the microphone is open, so the voice is raised to one full, even level. Peaks are rounded
  // off softly instead of being clipped, which keeps it clear.
  function louder(d) {
    var sum = 0, n = 0, i, v;
    for (i = 0; i < d.length; i++) { v = d[i]; if (v > 0.02 || v < -0.02) { sum += v * v; n++; } }
    var gain = n ? Math.max(1, Math.min(4, 0.26 / Math.sqrt(sum / n))) : 1, out = new Float32Array(d.length);
    for (i = 0; i < d.length; i++) { v = d[i] * gain; var a = Math.abs(v); out[i] = a <= 0.7 ? v : (v < 0 ? -1 : 1) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28)); }
    return out;
  }
  function tighten(blob) {
    var work = blob.arrayBuffer().then(function (data) { return audioContext().decodeAudioData(data); }).then(function (clip) {
      var d = clip.getChannelData(0), e = edges(d, clip.sampleRate);
      return e ? wav([louder(d.subarray(e[0], e[1]))], e[1] - e[0], clip.sampleRate) : blob;
    });
    return Promise.race([work, wait(500).then(function () { return blob; })]).catch(function () { return blob; });
  }
  // The standard voice reads at about 140 words a minute; people talk at about 160. A little under that stays clear.
  var PACE = 1.1;

  function Player(o) {
    var audio = new Audio(), queue = [], current = null, paused = false, ended = true, gate = false, dead = false;
    audio.preload = 'auto'; audio.setAttribute('playsinline', '');
    function unlock() { audio.src = SILENCE; var p = audio.play(); if (p) p.catch(function () {}); }
    function fetchClip(item) {
      if (item.ready) return;
      if (!info) { item.ready = voiceInfo().then(function () { item.ready = null; fetchClip(item); return item.ready; }); return; }
      var device = null;
      if (prefs.voice.indexOf('device:') === 0) device = deviceVoices(item.lang).find(function (v) { return 'device:' + v.voiceURI === prefs.voice; });
      if (device || info.voices.indexOf(item.lang) < 0) { item.device = device || bestDevice(item.lang); item.ready = Promise.resolve(null); return; }
      var url = TTS + '?lang=' + encodeURIComponent(item.lang) + '&voice=' + encodeURIComponent(/^device:/.test(prefs.voice) || prefs.voice === 'auto' ? (info.live[0] ? info.live[0].id : 'british') : prefs.voice) + '&text=' + encodeURIComponent(item.text);
      var abort = item.abort = new AbortController(), timer = setTimeout(function () { abort.abort(); }, 9000);
      item.ready = fetch(url, { signal: abort.signal }).then(function (r) { if (!r.ok) throw new Error('voice ' + r.status); if (r.headers.get('X-Aiva-Voice') === 'google') item.pace = PACE; return r.blob(); }).then(tighten)
        .then(function (b) { item.url = URL.createObjectURL(b); return item.url; })
        .catch(function () { item.device = bestDevice(item.lang); return null; }).finally(function () { clearTimeout(timer); });
    }
    function drop(item) { if (item.abort && !item.url) item.abort.abort(); if (item.url) URL.revokeObjectURL(item.url); item.url = null; }
    function next() {
      if (dead || paused || gate || current) return;
      var item = queue.shift();
      if (!item) { if (ended) { ended = false; o.onIdle(); } return; }
      current = item;
      fetchClip(item);
      queue.slice(0, 2).forEach(fetchClip); // the next sentences are prepared while this one plays
      item.ready.then(function (url) { if (current === item && !paused && !gate) play(item, url); else if (current === item) { current = null; queue.unshift(item); } });
    }
    function done(item) { if (current !== item) return; current = null; drop(item); next(); }
    function play(item, url) {
      function began() { if (current === item && !item.began) { item.began = true; o.onStart(item.text); } }
      if (url) {
        audio.onended = function () { done(item); };
        audio.onerror = function () { if (current === item) { item.device = bestDevice(item.lang); drop(item); speakDevice(item, began); } };
        audio.onplaying = began;
        audio.src = url; audio.defaultPlaybackRate = audio.playbackRate = prefs.rate * (item.pace || 1); audio.preservesPitch = true;
        var p = audio.play();
        if (p) p.catch(function (e) { if (current === item && e.name === 'NotAllowedError') { o.onBlocked(); done(item); } });
      } else speakDevice(item, began);
    }
    function speakDevice(item, began) {
      var s = window.speechSynthesis;
      if (!s || !item.device) { o.onNoVoice(item.lang); began(); done(item); return; } // shown on screen, never mispronounced
      var u = new window.SpeechSynthesisUtterance(item.text);
      u.voice = item.device; u.lang = item.device.lang; u.rate = prefs.rate;
      var guard = setTimeout(function () { done(item); }, 4000 + item.text.length * 140 / prefs.rate);
      u.onstart = began;
      u.onend = function () { clearTimeout(guard); if (item.utterance === u) done(item); };
      u.onerror = function (e) { clearTimeout(guard); if (item.utterance === u && !/interrupted|canceled/.test(e.error)) { o.onNoVoice(item.lang); done(item); } };
      item.utterance = u; item.guard = guard;
      s.cancel(); s.speak(u);
    }
    function halt() {
      audio.onended = audio.onerror = audio.onplaying = null;
      try { audio.pause(); } catch (e) {}
      if (current && current.utterance) { clearTimeout(current.guard); current.utterance = null; window.speechSynthesis.cancel(); }
    }
    return {
      unlock: unlock,
      say: function (text, lang) { var item = { text: text, lang: lang }; queue.push(item); if (queue.length <= 2) fetchClip(item); next(); },
      open: function () { ended = false; },          // a reply is on its way: running out of sentences is not the end
      end: function () { ended = true; next(); },     // the reply is complete
      gate: function (on) { gate = on; if (!on) next(); },
      active: function () { return !!(current && current.began) && !paused; },
      busy: function () { return !!current || queue.length > 0 || !ended; },
      line: function () { return current ? current.text : ''; },
      pause: function () {
        if (paused) return; paused = true;
        if (current && current.url && current.began) { audio.pause(); return; }
        halt(); if (current) { queue.unshift(current); current = null; }
      },
      resume: function () {
        if (!paused) return; paused = false;
        if (current) { var p = audio.play(); if (p) p.catch(function () { var c = current; if (c) done(c); }); } else next();
      },
      stop: function () { halt(); if (current) drop(current); queue.forEach(drop); queue = []; current = null; paused = gate = false; ended = false; },
      rate: function () { audio.playbackRate = prefs.rate * (current && current.pace || 1); },
      close: function () { this.stop(); dead = true; audio.removeAttribute('src'); }
    };
  }

  // ---------- The Live Voice screen ----------
  var CSS = '.avl{position:fixed;inset:0;z-index:2147483600;display:flex;flex-direction:column;align-items:center;color:#f7f3e6;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;background:radial-gradient(120% 80% at 50% 30%,#1f5a4e 0,#143c35 45%,#0b231f 100%);padding:calc(14px + env(safe-area-inset-top)) 18px calc(18px + env(safe-area-inset-bottom));box-sizing:border-box;overflow:hidden;touch-action:manipulation;animation:avl-in .25s ease-out}'
    + '.avl *{box-sizing:border-box}.avl button,.avl select,.avl input{font:inherit;color:inherit}.avl [hidden]{display:none!important}@keyframes avl-in{from{opacity:0;transform:scale(1.02)}}'
    + '.avl-top{width:100%;max-width:760px;display:flex;align-items:center;justify-content:space-between;gap:12px}.avl-top strong{font-size:17px;color:#e9cf8b}.avl-top small{display:block;color:#b9cbc4;font-size:12px}'
    + '.avl-round{width:46px;height:46px;border-radius:50%;border:1px solid rgba(233,207,139,.35);background:rgba(255,255,255,.06);cursor:pointer;display:grid;place-items:center;padding:0}.avl-round:hover{background:rgba(255,255,255,.13)}.avl button:focus-visible,.avl select:focus-visible,.avl input:focus-visible{outline:3px solid #e9cf8b;outline-offset:2px}.avl svg{width:22px;height:22px}'
    + '.avl-stage{position:relative;flex:1 1 auto;min-height:150px;width:100%;max-width:420px;display:grid;place-items:center;border:0;background:none;padding:0;cursor:pointer}.avl-stage canvas{position:absolute;inset:0;width:100%;height:100%}'
    + '.avl-orb{position:relative;width:112px;height:112px;border-radius:50%;display:grid;place-items:center;color:#102e29;background:radial-gradient(circle at 35% 28%,#fbeec4,#dcb75f 55%,#b98d36);box-shadow:0 0 50px rgba(233,207,139,.35)}.avl-orb svg{width:62px;height:62px}'
    + '.avl-view{display:none;width:100%;justify-content:center}.avl.seeing .avl-view{display:flex;flex:1 1 38%;min-height:120px}.avl.seeing .avl-stage,.avl.seeing.chat .avl-stage{flex:0 0 84px;min-height:0}.avl.seeing .avl-orb{width:46px;height:46px}.avl.seeing .avl-orb svg{width:26px;height:26px}.avl.seeing.chat .avl-feed{flex:1 1 30%}'
    + '.avl-state{font-size:21px;font-weight:650;min-height:32px}.avl-note{color:#f3dca2;font-size:14px;min-height:21px;text-align:center;max-width:560px}'
    + '.avl-feed{width:100%;max-width:680px;flex:0 1 0;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:0 2px;overflow-wrap:anywhere;overscroll-behavior:contain}.avl.chat .avl-feed{flex:1 1 60%;padding:10px 2px;-webkit-mask-image:linear-gradient(#0000,#000 16px);mask-image:linear-gradient(#0000,#000 16px)}.avl.chat .avl-stage{flex:0 0 168px;min-height:0}.avl.chat .avl-orb{width:76px;height:76px}.avl.chat .avl-orb svg{width:42px;height:42px}'
    + '.avl-row{max-width:88%;padding:10px 14px;border-radius:18px;background:rgba(255,255,255,.08);align-self:flex-start;border-bottom-left-radius:5px}.avl-row.you{align-self:flex-end;background:#e9cf8b;color:#102e29;border-radius:18px 18px 5px 18px;white-space:pre-wrap}.avl-row.now{opacity:.7}.avl-row p{margin:0 0 8px}.avl-row :last-child{margin-bottom:0}.avl-row a{color:#f0d797}.avl-row ul,.avl-row ol{margin:0 0 8px;padding-left:20px}'
    + '.avl-ask{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin:8px 0}.avl-ask button{border-radius:24px;border:1px solid #e9cf8b;padding:11px 20px;background:none;cursor:pointer}.avl-ask .go{background:#e9cf8b;color:#102e29;font-weight:650}'
    + '.avl-bar{display:flex;gap:clamp(8px,4vw,18px);justify-content:center;padding-top:12px}.avl-bar div{display:grid;justify-items:center;gap:5px;font-size:12px;color:#cfdcd6}.avl-bar .avl-round{width:60px;height:60px}.avl-bar .on{background:#e9cf8b;color:#102e29}.avl-bar .end{background:#b23a3a;border-color:#b23a3a;color:#fff}.avl-bar .end:hover{background:#c74848}'
    + '.avl-set{position:absolute;right:14px;top:calc(70px + env(safe-area-inset-top));width:min(350px,calc(100% - 28px));max-height:calc(100% - 100px);overflow:auto;z-index:2;background:#0e2b26;border:1px solid rgba(233,207,139,.35);border-radius:18px;padding:16px;box-shadow:0 18px 50px rgba(0,0,0,.45)}.avl-set label{display:block;font-size:13px;color:#cfdcd6;margin-bottom:12px}.avl-set select,.avl-type input{width:100%;margin-top:4px;padding:10px;border-radius:10px;border:1px solid rgba(233,207,139,.35);background:#143c35;font-size:16px}.avl-set input[type=range]{width:100%;accent-color:#e9cf8b}.avl-set p{font-size:12px;color:#b9cbc4;margin:0 0 12px}'
    + '.avl-type{display:flex;gap:8px;width:100%;max-width:520px;margin-top:6px}.avl-type input{margin:0}@media(max-height:560px){.avl-orb{width:74px;height:74px}.avl-orb svg{width:40px;height:40px}.avl-stage{min-height:90px}.avl-bar .avl-round{width:48px;height:48px}.avl.chat .avl-stage{flex-basis:92px}}@media(prefers-reduced-motion:reduce){.avl{animation:none}}';
  function svg(d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
  var I = {
    mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'), off: svg('<path d="M9 9v2a3 3 0 0 0 5 2M15 10V6a3 3 0 0 0-5.6-1.5M5 11a7 7 0 0 0 11 5.7M19 11a7 7 0 0 1-.6 2.8M12 18v3M3 3l18 18"/>'),
    pause: svg('<path d="M9 5v14M15 5v14"/>'), play: svg('<path d="M8 5l11 7-11 7z" fill="currentColor"/>'), end: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    set: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'), type: svg('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/>')
  };
  var LABEL = { connecting: 'Connecting…', listening: 'Listening', waiting: 'Tap to ask', hearing: 'Listening…', thinking: 'Thinking', speaking: 'Speaking', reconnecting: 'Reconnecting…', paused: 'Paused', muted: 'Microphone muted', confirm: 'Waiting for your approval', failed: 'Microphone unavailable' };
  var session = null, metrics = [];

  /* host: { icon, mount, ask(text, {replace, onText}) -> Promise<{spoken, error, confirm}>, abort(), confirm(yes), lang(), closed() } */
  function open(host) {
    if (session || !supported) return !!session;
    var box = document.createElement('section');
    box.className = 'avl'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Aiva Live Voice'); box.setAttribute('translate', 'no');
    box.innerHTML = '<style>' + CSS + '</style><div class="avl-top"><button type="button" class="avl-round" data-a="type" aria-label="Type a message">' + I.type + '</button><div style="text-align:center"><strong>Aiva Live</strong><small class="avl-meta">Voice conversation</small></div><button type="button" class="avl-round" data-a="set" aria-label="Voice settings" aria-expanded="false">' + I.set + '</button></div>'
      + '<div class="avl-view"></div><button type="button" class="avl-stage" data-a="tap" aria-label="Ask Aiva, or stop its reply"><canvas aria-hidden="true"></canvas><span class="avl-orb">' + host.icon + '</span></button>'
      + '<div class="avl-state" role="status" aria-live="polite"></div><div class="avl-note" role="status"></div>'
      + '<div class="avl-feed" role="log" aria-label="Conversation" tabindex="0"></div><div class="avl-ask" hidden><button type="button" class="go" data-a="yes">Confirm action</button><button type="button" data-a="no">Cancel</button></div>'
      + '<form class="avl-type" hidden><input type="text" dir="auto" maxlength="2000" aria-label="Message Aiva" placeholder="Type to Aiva…"><button class="avl-round" aria-label="Send" style="flex:0 0 46px">' + I.play + '</button></form>'
      + '<div class="avl-bar"><div><button type="button" class="avl-round" data-a="mute" aria-pressed="false">' + I.mic + '</button><span>Mute</span></div><div><button type="button" class="avl-round" data-a="pause">' + I.pause + '</button><span>Pause</span></div>' + (host.camera ? '<div><button type="button" class="avl-round" data-a="see" aria-pressed="false">' + host.camera.icon + '</button><span>Video</span></div>' : '') + '<div><button type="button" class="avl-round end" data-a="end">' + I.end + '</button><span>End</span></div></div>'
      + '<div class="avl-set" hidden><label>Language<select data-p="lang"></select></label><p class="avl-can"></p><label>Voice<select data-p="voice"></select></label><label>Speaking speed <output></output><input type="range" data-p="rate" min="0.7" max="1.5" step="0.05"></label><label>When Aiva answers<select data-p="ask"><option value="open">Automatic conversation (recommended)</option><option value="asked">When I tap or say “Aiva” (noisy places)</option><option value="once">One question at a time</option></select></label><label class="avl-barge">Interrupting Aiva<select data-p="barge"><option value="auto">Automatic (recommended)</option><option value="on">Just start speaking (best with headphones)</option><option value="tap">Only when I tap (noisy places)</option></select></label><label>Microphone<select data-p="mic"></select></label><p>Aiva uses echo cancellation, noise suppression and automatic volume. Recordings are not stored.</p></div>';
    (host.mount || document.body).appendChild(box);
    var q = function (s) { return box.querySelector(s); };
    var ui = { state: q('.avl-state'), note: q('.avl-note'), feed: q('.avl-feed'), meta: q('.avl-meta'), ask: q('.avl-ask'), set: q('.avl-set'), type: q('.avl-type'), canvas: q('canvas') };
    ['mute', 'pause', 'end'].concat(host.camera ? ['see'] : []).forEach(function (a) { var b = q('[data-a=' + a + ']'); b.setAttribute('aria-label', b.nextSibling.textContent); });
    var state = '', phase = 'connecting', trouble = false, muted = false, paused = false, confirming = false, failed = false, closed = false;
    var turn = 0, last = '', replyStarted = false, barged = false, endedAt = 0, tongue = base(host.lang()) || 'en', level = 0, noteTimer = null, wake = null, quietSince = Date.now(), spokeAgain = 0, sentAt = 0;
    var before = document.activeElement;
    var HINT = 'Tap the icon and speak, or say “Aiva” and your question.';
    var armed = false, armTimer = null, quietAt = 0, followUntil = 0; // followUntil: when listening for a follow-up question ends
    var unfinished = '', patient = false, leaving = false; // told to stop: the user gets time to finish; said goodbye: closing
    function onlyAsked() { return prefs.ask !== 'open'; }
    function invited() { return !onlyAsked() || armed; } // may what is heard now be answered?
    function follows() { return phase === 'thinking' && !replyStarted && !!last && Date.now() - sentAt < 2500; } // still finishing the question
    function arm(on, follow) {
      clearTimeout(armTimer); armed = on; followUntil = on && follow ? Date.now() + follow : 0;
      if (on) armTimer = setTimeout(function () { if (armed && phase === 'listening') arm(false); }, follow || 10000);
      show();
    }

    function show() {
      var s = failed ? 'failed' : paused ? 'paused' : confirming ? 'confirm' : trouble || navigator.onLine === false ? 'reconnecting' : muted && /listening|hearing/.test(phase) ? 'muted' : phase === 'listening' && !invited() ? 'waiting' : phase;
      if (s !== state) { state = s; ui.state.textContent = LABEL[s]; box.dataset.state = s; }
      if (s === 'waiting') { if (!ui.note.textContent) note(HINT, true); } else if (ui.note.textContent === HINT) note('');
    }
    function to(p) { phase = p; if (p === 'listening') quietSince = Date.now(); show(); }
    function note(t, keep) { clearTimeout(noteTimer); ui.note.textContent = t || ''; if (t && !keep) noteTimer = setTimeout(function () { ui.note.textContent = ''; show(); }, 7000); }

    var aloud = []; // what Aiva has said in the last moments
    var player = Player({
      onStart: function (line) {
        aloud.push({ text: line, at: Date.now() }); if (aloud.length > 12) aloud.shift();
        if (!replyStarted) {
          replyStarted = true;
          if (endedAt) { var ms = Date.now() - endedAt; metrics.push(ms); ui.meta.textContent = 'Replied in ' + (ms / 1000).toFixed(1) + ' s'; endedAt = 0; }
        }
        to('speaking');
        if (!told && tapOnly()) { told = true; note('Tap the icon to interrupt me.'); }
      },
      onIdle: function () {
        quietAt = Date.now();
        if (leaving) { close(true); return; }
        if (closed || phase === 'hearing') return;
        if (prefs.ask === 'asked' && !confirming && !muted && !paused) arm(true, FOLLOW_MS); // the next question needs no tap
        to('listening');
      },
      onBlocked: function () { note('Tap the Aiva icon to allow sound.', true); },
      onNoVoice: function (l) { note('No ' + langName(l) + ' voice is available here, so this reply is shown as text.', true); }
    });
    var ear = null, spokeAt = 0, told = false;
    // Interrupting by voice needs headphones, or a computer's better echo cancellation, unless the user chooses it.
    function tapOnly() {
      if (prefs.barge !== 'auto') return prefs.barge === 'tap';
      var t = mobile && ear && ear.track();
      return mobile && !/airpods|headphone|headset|earphone|earbud|buds|bluetooth|hands-?free/i.test(t && t.label || '');
    }
    function makeEar() {
      var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      return Ear({
        lang: function () { return prefs.lang; }, prefer: function () { return tongue; },
        fast: prefs.lang !== 'auto' && !mobile && /Chrome\//.test(UA) && !!SR && !!LOCALE[prefs.lang] && !/^(ckb|ku)$/.test(prefs.lang),
        playing: function () { return player.active(); },
        least: function () { return patient ? 2200 : 0; },
        onCommand: function (t, l) {
          if (closed || leaving || paused || confirming || !/speaking|thinking/.test(phase)) return;
          t = withoutEcho(t, recentWords()); var name = called(t); if (name) t = name;
          // A distorted echo is easily taken for "bye", so on its own the bare word only stops Aiva here.
          if (/^\W*bye(?:[- ]?bye)?\W*$/i.test(t) && !name) { hush(); note('Say bye once more to close, or carry on.', true); }
          else if (BYE.test(t)) { if (l) tongue = l; leave(t); }
          else if (STOP.test(t)) hush();
          else if (STOP_THEN.test(t)) { hush(); if (l) tongue = l; endedAt = Date.now(); send(t.replace(STOP_THEN, ''), false); }
        },
        deaf: function () { if (!tapOnly()) return false; if (phase === 'speaking') { spokeAt = Date.now(); return true; } return Date.now() - spokeAt < 350; },
        onLevel: function (l) { level = Math.max(l, level * 0.82); },
        onSpeech: function (first) {
          if (first) spokeAgain = Date.now();
          if (confirming || paused) return;
          if (onlyAsked() && !(armed && phase === 'listening' || phase === 'hearing' || follows())) return; // not spoken to (yet): nothing changes
          if (phase === 'speaking') { if (tapOnly()) return; barged = true; return; } // a cough or "mm-hm" never cuts Aiva off or changes its volume
          if (phase !== 'thinking') to('hearing');
          quietSince = Date.now();
        },
        onSure: function () { if (phase === 'thinking' && !confirming && !paused && (!onlyAsked() || follows())) player.gate(true); }, // still talking, not just a noise: the reply waits
        onFirm: function () { if (!onlyAsked() && barged && phase === 'speaking' && !confirming && !paused) { player.pause(); to('hearing'); } },
        wanted: function () { return invited() || follows(); },
        onPartial: function (t) {
          if (phase === 'thinking' || phase === 'speaking' || !invited()) return;
          hearRow(t, true);
          if (Date.now() - spokeAgain > 20000 && !ui.note.textContent) note('Take as long as you like. Tap the icon when you’ve finished.', true);
        },
        onTurn: heard,
        onState: function (s) { trouble = s === 'reconnecting'; show(); },
        onFail: function (m) { failed = true; show(); note(m, true); }
      });
    }
    function recentWords() { return aloud.filter(function (a) { return Date.now() - a.at < 30000; }).map(function (a) { return a.text; }).join(' '); }
    // "Stop": Aiva is silent at once, remembers where it was, and lets the user finish without hurrying them.
    function hush() {
      if (hearing) { hearing.remove(); hearing = null; }
      if (phase === 'hearing' && barged) phase = 'speaking'; // paused while the word was being said
      unfinished = phase === 'thinking' && !replyStarted ? last : ''; // stopped before a word was said: the rest joins what was said so far
      interrupt(true); patient = true;
      if (invited()) note('I’m listening. Take your time.', true);
    }
    // "Bye": a short goodbye, then Live Voice and the assistant close.
    function leave(text) {
      leaving = true; turn++; host.abort(); player.stop(); player.open(); ear.drop(); ear.mute(true); clearTimeout(armTimer);
      hearRow(text, false); var t = farewell(text, tongue) || FAREWELL.en; reply = null; sayRow(t, false); to('speaking');
      player.say(t, detect(t, tongue)); player.end();
      setTimeout(function () { close(true); }, 7000); // no voice, or no connection
    }
    function heard(text, meta) {
      if (closed || leaving) return;
      trouble = false;
      if (meta.failed && !text && invited()) note(meta.failed === true ? 'I missed that. Please say it again.' : meta.failed, true);
      var wasThinking = phase === 'thinking';
      // Heard while Aiva was speaking, or just after: its own voice is never answered.
      if (text && meta.overlap) text = withoutEcho(text, recentWords());
      if (text && THANKS.test(text)) text = '';
      if (text && !confirming) {
        var said = called(text);
        // In a noisy place, a goodbye between other people is not meant for Aiva.
        if (BYE.test(said || text) && (!onlyAsked() || armed || said || phase === 'speaking')) { if (meta.lang) tongue = meta.lang; leave(text); return; }
        if (!onlyAsked()) {
          var talking = phase === 'speaking' || barged || wasThinking;
          if (STOP.test(said || text)) { if (talking) hush(); else { if (hearing) { hearing.remove(); hearing = null; } to('listening'); patient = true; } return; }
          if (talking && STOP_THEN.test(text)) text = text.replace(STOP_THEN, '');
        }
      }
      if (onlyAsked() && !confirming) {
        var question = text ? called(text) : null, carryOn = wasThinking && !replyStarted && last && spokeAgain - sentAt < 2500;
        if (phase === 'speaking' || wasThinking && !carryOn) { // only "stop" or a tap ends a reply
          player.gate(false);
          if (STOP.test(question || text)) interrupt(true);
          return;
        }
        if (!wasThinking && !armed) {
          // Aiva saying its own name at the end of a reply must not wake it.
          if (question === null || spokeAgain < quietAt + 700) { to('listening'); return; }
          if (!question) { arm(true); return; }
          text = question;
        } else if (question) text = question;
        else if (question === '') text = '';
        if (!wasThinking && followUntil) {
          // Between questions: "okay" is not one, unless Aiva has just asked something, and "stop" ends the conversation.
          if (STOP.test(text)) { text = ''; followUntil = 1; }
          else if (NOD.test(text) && !/[?؟？]["'”’)]*\s*$/.test(aloud.length ? aloud[aloud.length - 1].text : '')) text = '';
          if (!text) { if (followUntil - Date.now() > 500) arm(true, followUntil - Date.now()); else arm(false); }
        } else if (!text && armed) { if (meta.unclear) note('I couldn’t hear that clearly. Please say it again.'); arm(true); }
      }
      var over = phase === 'speaking' || barged; // Aiva is, or was, in the middle of a reply
      if (!text || confirming || (over && (tapOnly() || NOD.test(text)))) {
        player.gate(false);
        if ((over || meta.overlap) && !text) ear.wasEcho();
        if (hearing) { hearing.remove(); hearing = null; }
        if (over) { var held = phase === 'hearing'; barged = false; if (phase !== 'listening' && player.busy()) { to('speaking'); if (held) player.resume(); } else to('listening'); } else if (!wasThinking) to('listening');
        show();
        return;
      }
      barged = false;
      if (meta.lang) tongue = meta.lang;
      endedAt = meta.endedAt || Date.now();
      // Carrying on before Aiva has said anything continues the same thought.
      if (unfinished) { var start = unfinished; unfinished = ''; send(start + ' ' + text, true); }
      else if (wasThinking && !replyStarted && last && spokeAgain - sentAt < 2500) send(last + ' ' + text, true); else send(text, false);
    }
    // The conversation, on screen as it happens.
    var hearing = null, reply = null, mine = null;
    function row(cls, text) {
      var near = ui.feed.scrollHeight - ui.feed.scrollTop - ui.feed.clientHeight < 90;
      var d = document.createElement('div'); d.className = 'avl-row' + (cls ? ' ' + cls : ''); d.dir = 'auto'; d.textContent = text;
      ui.feed.appendChild(d); box.classList.add('chat'); if (near) down();
      return d;
    }
    function down() { ui.feed.scrollTop = ui.feed.scrollHeight; }
    function hearRow(text, partial, replace) {
      if (!hearing) hearing = row('you', text);
      hearing.textContent = text; hearing.classList.toggle('now', partial); down();
      if (partial) return;
      if (replace && mine) { mine.remove(); if (reply) reply.remove(); }
      mine = hearing; hearing = null;
    }
    function sayRow(full, partial) {
      var near = ui.feed.scrollHeight - ui.feed.scrollTop - ui.feed.clientHeight < 120;
      if (!reply) reply = row('', '');
      if (partial) reply.innerHTML = host.render(tidy(full)); else reply.replaceChildren(rich(full, host.render));
      if (near) down(); // reading back through the chat is never disturbed
    }
    // Where Aiva was when the user stopped it or spoke over it, so the next answer keeps the thread.
    var cutOff = '';
    function lastLine() { return aloud.length ? aloud[aloud.length - 1].text.slice(0, 300) : ''; }
    function spokeOver(replace) { return !replace && replyStarted && player.busy(); }
    async function send(text, replace) {
      var id = ++turn, attempt = 0, chunk;
      var stopped = cutOff; cutOff = ''; patient = false;
      if (!stopped && spokeOver(replace)) stopped = lastLine();
      player.stop(); player.open(); replyStarted = false; last = text; sentAt = Date.now();
      clearTimeout(armTimer); armed = false; followUntil = 0;
      hearRow(text, false, replace); reply = null; ui.ask.hidden = true; confirming = false;
      note(''); to('thinking');
      for (;;) {
        // The whole reply decides the voice of a short sentence, so English is never read with a foreign accent.
        chunk = Chunker(function (s) { if (id !== turn || closed) return; player.say(s, detect(s, detect(got || s, detect(text, tongue)))); });
        var got = '', out;
        try {
          out = await host.ask(text, { replace: replace || attempt > 0, stopped: stopped, onText: function (full) {
            if (id !== turn || closed) return;
            got = full; sayRow(full, true); chunk.feed(full, false);
          } });
        } catch (e) { out = { error: 'server' }; }
        if (id !== turn || closed) return;
        if (out.error && out.error !== 'stopped' && !chunk.count() && attempt < 2 && /network|timeout|server/.test(out.error)) {
          attempt++; trouble = true; show(); await wait(700 * attempt); await online(30000); trouble = false; show();
          if (id !== turn || closed) return;
          continue;
        }
        break;
      }
      if (out.error && !got) {
        note(out.message || 'I couldn’t reach Aiva just now. Please say that again.', true);
        player.end();
        return;
      }
      if (got) { sayRow(got, false); chunk.feed(got, true); }
      if (out.spoken && !got) { sayRow(out.spoken, false); chunk.feed(out.spoken, true); }
      if (out.links && host.links) { var links = host.links(out.links); if (links) row('', '').appendChild(links); }
      if (out.items && out.items.length) { var list = host.results(out.items); if (list) row('', '').appendChild(list); }
      if (out.confirm) {
        confirming = true; ui.ask.hidden = false; ear.drop();
        if (got) { reply = null; sayRow(out.confirm, false); player.say(spoken(out.confirm).slice(0, 200), detect(out.confirm, tongue)); }
        show();
      }
      player.end();
    }
    async function decide(yes) {
      if (!confirming) return;
      confirming = false; ui.ask.hidden = true; player.stop(); player.open(); ear.drop();
      var id = ++turn; to('thinking'); replyStarted = false; endedAt = 0; last = '';
      var out = await host.confirm(yes);
      if (id !== turn || closed) return;
      var t = out && out.spoken || (yes ? 'I couldn’t confirm whether that finished. Please check before trying again.' : 'Cancelled. Nothing was changed.');
      reply = null; sayRow(t, false);
      if (out && out.items && out.items.length) { var list = host.results(out.items); if (list) row('', '').appendChild(list); }
      player.say(spoken(t).slice(0, 210), detect(t, 'en')); player.end();
    }
    function interrupt(quiet) { // quiet: told to stop, so nothing more is expected
      if (failed) { retryMic(); return; }
      if (leaving) { close(true); return; }
      if (paused) { act.pause(); return; }
      if (phase === 'hearing') { ear.finish(); return; }
      if (state === 'waiting') { audioContext(); player.unlock(); ear.drop(); note(''); arm(true); return; }
      if (phase === 'speaking' || phase === 'thinking') { if (replyStarted) cutOff = lastLine(); turn++; player.stop(); host.abort(); barged = false; quietAt = Date.now(); if (quiet !== true && prefs.ask === 'asked') { ear.drop(); arm(true, FOLLOW_MS); } else arm(false); to('listening'); }
      audioContext(); player.unlock();
    }
    async function retryMic() {
      failed = false; to('connecting');
      try { ear.close(); ear = makeEar(); await ear.start(); to('listening'); note(''); if (info) ability(info); } catch (e) { failed = true; show(); note(micMessage(e), true); }
    }
    var act = {
      tap: interrupt, end: function () { close(); },
      see: async function () {
        var b = q('[data-a=see]'); if (b.disabled) return; b.disabled = true;
        var was = box.classList.contains('seeing');
        // The picture must be visible before the camera starts: iPhones do not play a hidden one.
        box.classList.add('seeing'); if (!was) note('Opening the camera…', true);
        try { var on = await host.camera.toggle(q('.avl-view')); if (closed) return; box.classList.toggle('seeing', on); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); note(on ? 'Aiva can see your camera. Show it something and ask.' : ''); }
        catch (e) { box.classList.remove('seeing'); note(e.message || 'The camera could not start.', true); }
        b.disabled = false;
      }, yes: function () { decide(true); }, no: function () { decide(false); },
      mute: function () { muted = !muted; arm(false); ear.mute(muted); var b = q('[data-a=mute]'); b.classList.toggle('on', muted); b.innerHTML = muted ? I.off : I.mic; b.setAttribute('aria-pressed', String(muted)); b.nextSibling.textContent = muted ? 'Unmute' : 'Mute'; b.setAttribute('aria-label', b.nextSibling.textContent); if (!muted && phase === 'hearing') to('listening'); show(); },
      pause: async function () {
        paused = !paused; arm(false);
        var b = q('[data-a=pause]'); b.classList.toggle('on', paused); b.innerHTML = paused ? I.play : I.pause; b.nextSibling.textContent = paused ? 'Resume' : 'Pause'; b.setAttribute('aria-label', b.nextSibling.textContent);
        if (paused) { player.pause(); ear.hold(); awake(false); show(); return; } // the microphone is really off while paused
        awake(true); audioContext(); show();
        try { await ear.resume(); if (muted) ear.mute(true); } catch (e) { failed = true; show(); note(micMessage(e), true); }
        barged = false; player.gate(false); player.resume();
        if (phase === 'hearing') to('listening');
      },
      set: function () { ui.set.hidden = !ui.set.hidden; q('[data-a=set]').setAttribute('aria-expanded', String(!ui.set.hidden)); if (!ui.set.hidden) fill(); },
      type: function () { ui.type.hidden = !ui.type.hidden; if (!ui.type.hidden) ui.type.querySelector('input').focus(); }
    };
    box.addEventListener('click', function (e) { var b = e.target.closest('[data-a]'); if (b) act[b.dataset.a](); else if (!ui.set.hidden && !ui.set.contains(e.target)) act.set(); });
    box.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); if (!ui.set.hidden) act.set(); else close(); }
      if (e.key !== 'Tab') return;
      var f = Array.from(box.querySelectorAll('button,select,input')).filter(function (x) { return x.getClientRects().length; }), a = document.activeElement;
      if (e.shiftKey && a === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && a === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    });
    ui.type.addEventListener('submit', function (e) {
      e.preventDefault(); var i = ui.type.querySelector('input'), t = i.value.trim();
      if (!t || paused) return;
      i.value = ''; player.unlock(); ear.drop(); barged = false; unfinished = ''; endedAt = Date.now(); send(t, false);
    });

    async function fill() {
      var v = await voiceInfo(), pick = function (p) { return ui.set.querySelector('[data-p=' + p + ']'); };
      function options(sel, list, value) { sel.replaceChildren.apply(sel, list.map(function (x) { return new Option(x[1], x[0]); })); sel.value = value; if (sel.selectedIndex < 0) sel.selectedIndex = 0; }
      var rest = v.hears.filter(function (c) { return PRIORITY.indexOf(c) < 0; }).map(function (c) { return [c, langName(c)]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); });
      options(pick('lang'), [['auto', 'Detect automatically']].concat(PRIORITY.map(function (c) { return [c, langName(c)]; }), rest), prefs.lang);
      var l = prefs.lang === 'auto' ? 'en' : prefs.lang;
      options(pick('voice'), [['auto', v.live.length ? 'Best available · premium British' : 'Best available · natural British English']]
        .concat(v.live.map(function (x) { return [x.id, x.name]; }), v.live.length ? [['british', 'Standard British']] : [],
          deviceVoices(l).sort(function (a, b) { return voiceScore(b) - voiceScore(a); }).slice(0, 25).map(function (x) { return ['device:' + x.voiceURI, x.name + ' (on this device)']; })), prefs.voice);
      pick('rate').value = prefs.rate; pick('barge').value = prefs.barge; pick('ask').value = onlyAsked() ? 'asked' : 'open'; q('.avl-barge').hidden = onlyAsked(); ui.set.querySelector('output').textContent = prefs.rate.toFixed(2) + '×';
      ability(v);
      var mics = await navigator.mediaDevices.enumerateDevices().catch(function () { return []; });
      options(pick('mic'), [['', 'Automatic (follows your headphones)']].concat(mics.filter(function (d) { return d.kind === 'audioinput' && d.deviceId && !/^(default|communications)$/.test(d.deviceId); }).map(function (d, i) { return [d.deviceId, d.label || 'Microphone ' + (i + 1)]; })), prefs.mic);
    }
    function ability(v) {
      if (prefs.lang === 'auto') { q('.avl-can').textContent = v.hears.indexOf('ckb') >= 0 ? 'Aiva detects the language you speak, Kurdish included, and replies in it.' : 'Aiva detects the language you speak and replies in it. Spoken Kurdish is not switched on yet; you can type it.'; return; }
      var hears = v.hears.indexOf(prefs.lang) >= 0, says = v.voices.indexOf(prefs.lang) >= 0 ? 'natural voice' : bestDevice(prefs.lang) ? 'device voice' : '';
      q('.avl-can').textContent = langName(prefs.lang) + ': ' + (hears ? 'speech recognition available' : 'speech recognition is not available yet, so type your message') + '; ' + (says ? 'replies use a ' + says : 'no voice on this device, so replies are shown as text') + '.';
      if (!hears) { note('Aiva cannot recognise spoken ' + langName(prefs.lang) + ' yet. Type your message and Aiva will answer in ' + langName(prefs.lang) + '.', true); ui.type.hidden = false; }
    }
    ui.set.addEventListener('input', function (e) {
      var p = e.target.dataset.p; if (!p) return;
      prefs[p] = p === 'rate' ? Number(e.target.value) : e.target.value; savePrefs();
      if (p === 'rate') { player.rate(); ui.set.querySelector('output').textContent = prefs.rate.toFixed(2) + '×'; }
      if (p === 'mic') ear.reopen();
      if (p === 'ask') { ear.drop(); q('.avl-barge').hidden = onlyAsked(); if (phase === 'hearing') phase = 'listening'; arm(false); }
      if (p === 'lang') { note(''); if (prefs.lang !== 'auto') tongue = prefs.lang; if (/^device:/.test(prefs.voice)) { prefs.voice = 'auto'; savePrefs(); } fill(); if (!paused) retryMic(); }
    });

    async function awake(on) {
      try { if (on && !wake && navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); else if (!on && wake) { var w = wake; wake = null; await w.release(); } } catch (e) { wake = null; }
    }
    function net() { show(); if (navigator.onLine === false) note('You’re offline. Aiva will carry on when the connection returns.', true); else note(''); }
    function devices() { if (!paused && !closed && !prefs.mic) setTimeout(function () { var t = ear.track(); if (!closed && (!t || t.readyState === 'ended')) ear.reopen(); }, 600); }
    function shown() { if (!document.hidden) { wake = null; if (!paused) awake(true); draw(); } }
    window.addEventListener('online', net); window.addEventListener('offline', net); document.addEventListener('visibilitychange', shown);
    if (navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', devices);
    // Saves battery and data: after an hour of quiet the microphone is switched off until Resume.
    var idleTimer = setInterval(function () { if (!paused && phase === 'listening' && Date.now() - quietSince > 3600000) { act.pause(); note('Paused after an hour of quiet. Tap Resume to carry on.', true); } }, 15000);

    // Waveform ring: follows the microphone while listening and moves gently while Aiva thinks or speaks.
    var g = ui.canvas.getContext('2d'), drawing = false, lastDraw = 0, bars = new Float32Array(56), still = window.matchMedia('(prefers-reduced-motion:reduce)').matches;
    function draw(now) {
      if (closed || document.hidden) { drawing = false; return; }
      if (now === undefined) { if (drawing) return; drawing = true; requestAnimationFrame(draw); return; }
      requestAnimationFrame(draw);
      if (now - lastDraw < (still || paused ? 250 : 33)) return;
      lastDraw = now;
      var r = ui.canvas.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1), w = Math.round(r.width * d), h = Math.round(r.height * d);
      if (ui.canvas.width !== w || ui.canvas.height !== h) { ui.canvas.width = w; ui.canvas.height = h; }
      g.clearRect(0, 0, w, h); g.translate(w / 2, h / 2);
      var inner = Math.min(68 * d, Math.min(w, h) * 0.3), room = Math.max(6, Math.min(w, h) / 2 - inner - 4 * d), t = now / 1000, live = /listening|hearing/.test(state);
      var volume = live ? Math.min(1, level * 9) : 0;
      for (var i = 0; i < bars.length; i++) {
        var wave = 0.5 + 0.5 * Math.sin(i * 0.9 + t * 5) * Math.cos(i * 0.37 - t * 3.1);
        var aim = live ? 0.04 + volume * (0.35 + 0.65 * wave) : state === 'speaking' && !still ? 0.12 + 0.5 * wave * (0.6 + 0.4 * Math.sin(t * 2.3)) : /thinking|reconnecting|connecting/.test(state) && !still ? 0.05 + 0.28 * Math.max(0, Math.cos(i / bars.length * 6.283 - t * 3)) : 0.04;
        bars[i] += (aim - bars[i]) * 0.35;
        var a = i / bars.length * 6.283 - 1.571, c = Math.cos(a), s = Math.sin(a), len = inner + bars[i] * room;
        g.strokeStyle = state === 'reconnecting' || state === 'failed' ? '#e09a6a' : live ? '#7fd6b4' : '#e9cf8b'; g.lineWidth = 3.4 * d; g.lineCap = 'round';
        g.beginPath(); g.moveTo(c * inner, s * inner); g.lineTo(c * len, s * len); g.stroke();
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    function close(bye) {
      if (closed) return;
      closed = true; turn++; session = null;
      ear.close(); player.close(); awake(false); clearInterval(idleTimer); clearTimeout(noteTimer); clearTimeout(armTimer);
      window.removeEventListener('online', net); window.removeEventListener('offline', net); document.removeEventListener('visibilitychange', shown);
      if (navigator.mediaDevices.removeEventListener) navigator.mediaDevices.removeEventListener('devicechange', devices);
      if (ctx && ctx.suspend) ctx.suspend().catch(function () {});
      audioSession('auto'); box.remove(); host.closed(bye === true);
      if (before && before.focus) before.focus();
    }
    session = { close: close, state: function () { return state; } };
    // Everything that needs the tap happens now, before any waiting.
    audioSession('play-and-record'); audioContext(); player.unlock(); to('connecting'); draw(); awake(true);
    if (prefs.lang !== 'auto') tongue = prefs.lang;
    voiceInfo().then(function (v) { if (!closed && prefs.lang !== 'auto') ability(v); });
    warm();
    ear = makeEar();
    ear.start().then(function () { if (!closed) to('listening'); }, function (e) { if (!closed) { failed = true; show(); note(micMessage(e), true); } })
      .then(function () { if (!closed && host.camera && host.camera.now) act.see(); }); // the camera waits for the microphone question
    q('[data-a=end]').focus({ preventScroll: true });
    return true;
  }

  // ---------- Photos, videos, drawings and documents inside a reply ----------
  var FILE = /^[ \t]*```(?:(?:file|doc|document):[ \t]*)?([^\n`]{0,120})\n([\s\S]*?)(?:\n[ \t]*```|$)/m;
  // While a reply is still being written: markers and file contents wait until they are complete.
  function tidy(t) { return t.replace(MARK, '').replace(/\[\[[^\]]*$/, '').replace(/^[ \t]*```[\s\S]*?(?:\n[ \t]*```|$)/gm, '\n_Writing your document…_\n'); }
  function isRich(t) { MARK.lastIndex = 0; return MARK.test(t) || FILE.test(t); }
  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function rich(text, render) {
    var out = document.createDocumentFragment(), rest = String(text), m;
    if (!document.getElementById('avl-cards')) { var css = make('style'); css.id = 'avl-cards'; css.textContent = CARDS; document.head.appendChild(css); }
    function words(t) { if (!t.trim()) return; var d = make('div'); d.innerHTML = render(t); out.appendChild(d); }
    function marks(t) { var at = 0, k; MARK.lastIndex = 0; while ((k = MARK.exec(t))) { words(t.slice(at, k.index)); out.appendChild(mediaCard(k[1].toLowerCase(), k[2].trim())); at = MARK.lastIndex; } words(t.slice(at)); }
    while ((m = FILE.exec(rest))) { marks(rest.slice(0, m.index)); out.appendChild(fileCard(fileName(m[1].trim()), m[2])); rest = rest.slice(m.index + m[0].length); }
    marks(rest);
    return out;
  }
  // Wikimedia Commons is asked by this browser directly: Aiva's server shares its address with others and can be rate-limited.
  function commons(kind, q) {
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 7000);
    function plain(html, max) { return new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent.replace(/\s+/g, ' ').trim().slice(0, max); }
    return fetch('https://commons.wikimedia.org/w/api.php?origin=*&action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url%7Cmime%7Cextmetadata&iiurlwidth=960&iiextmetadatafilter=Artist%7CLicenseShortName&gsrsearch=' + encodeURIComponent(q + ' filetype:' + (kind === 'video' ? 'video' : 'bitmap')), { signal: ctl.signal, credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : {}; }).then(function (d) {
        var pages = d.query && d.query.pages || {};
        return Object.keys(pages).map(function (k) { return pages[k]; }).sort(function (a, b) { return a.index - b.index; }).map(function (p) {
          var i = (p.imageinfo || [])[0] || {}, m = i.extmetadata || {};
          if (!(kind === 'video' ? /^video\// : /^image\/(?:jpeg|png|webp)$/).test(i.mime || '')) return null;
          return { url: kind === 'video' ? i.url : i.thumburl || i.url, page: i.descriptionurl, title: String(p.title).replace(/^File:/, '').replace(/\.\w{2,5}$/, '').slice(0, 200),
            credit: plain(m.Artist && m.Artist.value, 80) || 'Wikimedia Commons', licence: plain(m.LicenseShortName && m.LicenseShortName.value, 40) };
        }).filter(Boolean).slice(0, 4);
      }).catch(function () { return []; }).finally(function () { clearTimeout(timer); });
  }
  function mediaCard(kind, q) {
    var card = make('figure', 'avc'), status = make('figcaption', '', kind === 'draw' ? 'Drawing…' : 'Finding a ' + kind + '…');
    card.appendChild(status);
    var url = '/api/live-media?kind=' + kind + '&q=' + encodeURIComponent(q);
    function failed(busy) { status.textContent = kind === 'draw' ? 'The drawing could not be made just now.' : busy === true ? 'The picture library is busy just now.' : 'No freely licensed ' + kind + ' of “' + q + '” was found.'; if (kind !== 'draw') { status.append(' '); status.appendChild(link(kind === 'video' ? 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q) : 'https://commons.wikimedia.org/w/index.php?ns6=1&search=' + encodeURIComponent(q), kind === 'video' ? 'Search YouTube' : 'Search photos')); } }
    function link(href, text) { var a = make('a', '', text); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
    if (kind === 'draw') {
      var pic = make('img'); pic.alt = q; pic.src = url;
      pic.onload = function () { card.insertBefore(pic, status); status.textContent = 'Drawn by Aiva AI · '; var save = make('a', '', 'Download'); save.href = url; save.download = 'aiva-drawing.jpg'; status.appendChild(save); };
      pic.onerror = function () { failed(); };
      return card;
    }
    commons(kind, q).then(function (list) { return list.length ? { items: list } : fetch(url).then(function (r) { if (!r.ok) throw new Error('busy'); return r.json(); }); }).then(function (d) {
      var items = (d.items || []).filter(function (i) { return /^https:\/\/(?:[\w-]+\.)?wikimedia\.org\//.test(i.url) && /^https:\/\/commons\.wikimedia\.org\//.test(i.page); }), n = 0;
      (function show() {
        var i = items[n++], media;
        if (!i) { if (media) media.remove(); failed(); return; }
        if (kind === 'video') { media = make('video'); media.controls = true; media.preload = 'metadata'; media.playsInline = true; } else { media = make('img'); media.alt = i.title; }
        media.onerror = function () { media.remove(); show(); };
        media.src = i.url; card.insertBefore(media, status);
        status.textContent = ''; status.appendChild(link(i.page, i.title)); status.append(' · ' + i.credit + (i.licence ? ' · ' + i.licence : ''));
        if (kind === 'video') { status.append(' · '); status.appendChild(link('https://www.youtube.com/results?search_query=' + encodeURIComponent(q), 'More on YouTube')); }
      })();
    }).catch(function () { failed(true); });
    return card;
  }
  // Code arrives with only its language: ```python
  function fileName(n) { return /\./.test(n) ? n : 'aiva.' + ({ python: 'py', javascript: 'js', typescript: 'ts', html: 'html', css: 'css', json: 'json', bash: 'sh', shell: 'sh', csharp: 'cs', 'c++': 'cpp', ruby: 'rb', rust: 'rs', java: 'java', php: 'php', sql: 'sql', csv: 'csv', xml: 'xml' }[n.toLowerCase()] || 'txt'); }
  function fileCard(name, body) {
    name = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').slice(0, 80) || 'aiva.txt';
    var ext = (/\.([a-z0-9]{1,8})$/i.exec(name) || ['', ''])[1].toLowerCase();
    if (ext === 'docx') { name = name.slice(0, -1); ext = 'doc'; } // an HTML document that Word, Pages and Google Docs open
    if (!ext || /^(?:pdf|xlsx?|pptx?|zip|exe|bat|cmd|com|scr|msi|vbs|ps1|jar|lnk)$/.test(ext)) { name = name.replace(/\.[a-z0-9]{1,8}$/i, '') + (/^xls/.test(ext) ? '.csv' : ext === 'pdf' ? '.doc' : '.txt'); ext = name.split('.').pop(); }
    var word = ext === 'doc', html = word || ext === 'html' || ext === 'htm', data = body, type = word ? 'application/msword' : ext === 'csv' ? 'text/csv' : 'text/plain';
    if (word) data = '\ufeff<html><head><meta charset="utf-8"><style>body{font:12pt/1.5 Calibri,Arial,sans-serif}</style></head><body>' + (/<(?:p|h[1-6]|ul|ol|table|div|br)\b/i.test(body) ? body : body.split(/\n{2,}/).map(function (p) { return '<p>' + p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>') + '</p>'; }).join('')) + '</body></html>';
    else if (ext === 'csv') data = '\ufeff' + body;
    var card = make('div', 'avc avc-file'), head = make('div', 'avc-head'), pre = make('pre');
    pre.dir = 'auto'; pre.textContent = html ? new DOMParser().parseFromString(body.replace(/<\/(?:p|h[1-6]|li|tr|div)>|<br\s*\/?>/gi, '$&\n'), 'text/html').body.textContent.replace(/\n{3,}/g, '\n\n').trim() : body;
    head.appendChild(make('strong', '', '📄 ' + name));
    function button(text, act) { var b = make('button', '', text); b.type = 'button'; b.addEventListener('click', function (e) { e.stopPropagation(); act(b); }); head.appendChild(b); }
    button('Download', function () { var u = URL.createObjectURL(new Blob([data], { type: type + ';charset=utf-8' })), a = make('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 30000); });
    button('Copy', function (b) { navigator.clipboard && navigator.clipboard.writeText(pre.textContent).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1500); }, function () {}); });
    card.appendChild(head); card.appendChild(pre);
    return card;
  }
  var CARDS = '.avc{margin:8px 0;border-radius:14px;overflow:hidden;background:#0e2b26;color:#f7f3e6;border:1px solid rgba(192,150,73,.45);max-width:520px}.avc img,.avc video{display:block;width:100%;max-height:46vh;object-fit:contain;background:#081a17}.avc figcaption{padding:8px 12px;font-size:12px;line-height:1.45}.avc a{color:#f0d797}.avc-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 12px}.avc-head strong{flex:1 1 140px;font-size:14px;overflow-wrap:anywhere}.avc-head button{border:1px solid #e9cf8b;border-radius:16px;background:none;color:#f7f3e6;padding:6px 12px;font:600 13px system-ui,sans-serif;cursor:pointer}.avc pre{margin:0;padding:12px;max-height:220px;overflow:auto;white-space:pre-wrap;font:13px/1.5 system-ui,sans-serif;background:rgba(0,0,0,.22)}';

  /* One spoken message for the chat box: no time limit, ends after a silence or finish(). */
  function dictate(o) {
    var over = false;
    var ear = Ear({ lang: o.lang, prefer: o.prefer, quietMs: o.quietMs || 2000, waitMs: 9000, once: true, onPartial: o.onPartial, onLevel: o.onLevel,
      onFail: function (m) { stop(); o.onEnd('', m); },
      onTurn: function (text, meta) { stop(); o.onEnd(text, meta.failed ? meta.failed === true ? 'Aiva could not write down what you said.' : meta.failed : ''); } });
    function stop() { over = true; ear.close(); if (ctx && ctx.suspend && !session) ctx.suspend().catch(function () {}); }
    audioContext();
    ear.start().catch(function (e) { if (!over) { stop(); o.onEnd('', micMessage(e)); } });
    return { finish: function () { if (!over) ear.finish(); }, cancel: function () { if (!over) stop(); }, busy: function () { return ear.busy(); } };
  }

  window.AivaLive = {
    supported: supported, open: open, close: function () { if (session) session.close(); }, active: function () { return !!session; },
    state: function () { return session ? session.state() : 'closed'; }, dictate: dictate, isRich: isRich, rich: rich, farewell: farewell, tidy: tidy, metrics: function () { return metrics.slice(); },
    _test: { withoutEcho: withoutEcho, edges: edges, louder: louder, Chunker: Chunker, detect: detect, patience: patience, spoken: spoken, tidy: tidy, isRich: isRich, NOD: NOD, called: called, THANKS: THANKS, STOP: STOP, STOP_THEN: STOP_THEN, BYE: BYE }
  };
})();
