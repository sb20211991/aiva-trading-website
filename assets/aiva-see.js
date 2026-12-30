/* Shows Aiva things: photos, videos and the live camera, for the chat (aiva-ai.js) and Live Voice (aiva-live.js). The app
   and the website each have their own copy; scripts/see-test.mjs checks that the two are identical.
   Pictures are made smaller on this device, sent with the question to the AI that answers, and are not stored: they are
   gone when the page closes. Nothing is sent until the user asks something. The camera light goes off when it is closed. */
(function () {
  'use strict';
  if (window.AivaSee) return;
  var MAX = 8, SIDE = 1280, FRAME_SIDE = 768, BYTES = 3000000, CLIP_MS = 16000;
  var canCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  var TEXT = {
    en: { add: 'Add a photo or video, or open the camera', pick: 'Upload photo or video', camera: 'Take a photo', film: 'Record a video', live: 'Show Aiva live', what: 'What is this?', video: 'What happens in this video?', remove: 'Remove', close: 'Close the camera', flip: 'Turn the camera round', snap: 'Take a photo', rec: 'Record a short video', stop: 'Stop recording', reading: 'Preparing…',
      hint: 'Press the white button to take a photo.', hintFilm: 'Press the red button and record up to 15 seconds. Aiva sees it but does not hear it.', opening: 'Opening the camera…', slow: 'The camera is not opening. Allow the camera for this site, then try again.', full: 'You can add up to 8 photos at a time.', type: 'Aiva can look at photos and videos only.', bad: 'This file could not be opened. Try a JPEG or PNG photo, or an MP4 video.', denied: 'The camera is blocked. Allow the camera for this site in your browser settings, then try again.', none: 'No camera was found on this device.', used: 'The camera could not start. Close other apps that use it and try again.' },
    ckb: { add: 'وێنە یان ڤیدیۆ زیاد بکە، یان کامێرا بکەرەوە', pick: 'وێنە یان ڤیدیۆ هەڵبژێرە', camera: 'وێنە بگرە', film: 'ڤیدیۆ تۆمار بکە', live: 'ڕاستەوخۆ پیشانی Aiva بدە', what: 'ئەمە چییە؟', video: 'لەم ڤیدیۆیەدا چی ڕوودەدات؟', remove: 'لابردن', close: 'کامێرا دابخە', flip: 'کامێرا بگۆڕە', snap: 'وێنە بگرە', rec: 'ڤیدیۆیەکی کورت تۆمار بکە', stop: 'تۆمارکردن بوەستێنە', reading: 'ئامادە دەکرێت…',
      hint: 'دوگمە سپییەکە دابگرە بۆ وێنەگرتن.', hintFilm: 'دوگمە سوورەکە دابگرە و تا ١٥ چرکە تۆمار بکە. Aiva دەیبینێت، بەڵام دەنگەکەی نابیستێت.', opening: 'کامێرا دەکرێتەوە…', slow: 'کامێرا ناکرێتەوە. ڕێگە بە کامێرا بدە و دووبارە هەوڵ بدەرەوە.', full: 'دەتوانیت لە یەک کاتدا تا ٨ وێنە زیاد بکەیت.', type: 'Aiva تەنها دەتوانێت سەیری وێنە و ڤیدیۆ بکات.', bad: 'ئەم فایلە نەکرایەوە. وێنەی JPEG یان PNG، یان ڤیدیۆی MP4 تاقی بکەرەوە.', denied: 'کامێرا ڕێگەپێدراو نییە. لە ڕێکخستنەکانی وێبگەڕەکەت ڕێگە بە کامێرا بدە و دووبارە هەوڵ بدەرەوە.', none: 'هیچ کامێرایەک لەم ئامێرەدا نەدۆزرایەوە.', used: 'کامێرا دەستی پێ نەکرد. ئەپەکانی تری کامێرا دابخە و دووبارە هەوڵ بدەرەوە.' }
  };
  function icon(d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
  var I = { film: icon('<rect x="3" y="6" width="12" height="12" rx="3"/><path d="M15 11l6-3v8l-6-3"/>'), eye: icon('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'), plus: icon('<path d="M12 5v14M5 12h14"/>'), photo: icon('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M4 18l5.5-5 4 3.5L17 13l4 4"/>'),
    camera: icon('<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>'), flip: icon('<path d="M4 11a8 8 0 0 1 14-4l2 2M20 13a8 8 0 0 1-14 4l-2-2M20 4v5h-5M4 20v-5h5"/>'), x: icon('<path d="M6 6l12 12M18 6L6 18"/>') };
  var CSS = '.avs-add{width:40px;height:40px;border:0;border-radius:12px;background:transparent;color:inherit;display:grid;place-items:center;cursor:pointer;flex:none;padding:0;margin-left:-8px}.avs-add:hover{background:rgba(127,127,127,.16)}.avs-add svg{width:22px;height:22px}'
    + '.avs-menu{position:absolute;left:12px;bottom:100%;margin-bottom:6px;z-index:5;background:#fff;color:#102e29;border:1px solid #d9ded8;border-radius:14px;box-shadow:0 12px 34px rgba(16,46,41,.22);padding:6px;display:grid;min-width:190px}.avs-menu[hidden],.avs-strip[hidden]{display:none}.avs-menu button{display:flex;align-items:center;gap:10px;min-height:44px;padding:8px 12px;border:0;border-radius:9px;background:none;color:inherit;font:inherit;font-size:15px;text-align:start;cursor:pointer}.avs-menu button:hover{background:#eef2ec}.avs-menu svg{width:20px;height:20px}'
    + '.avs-strip{display:flex;gap:8px;overflow-x:auto;padding:2px 0 8px;align-items:center;font-size:13px}.avs-thumb{position:relative;flex:none;width:62px;height:62px;border-radius:12px;overflow:hidden;background:#dfe5de}.avs-thumb img{width:100%;height:100%;object-fit:cover;display:block}.avs-thumb i{position:absolute;left:4px;bottom:3px;font:600 11px/1.3 system-ui;color:#fff;background:rgba(0,0,0,.62);border-radius:6px;padding:0 5px}.avs-thumb button{position:absolute;right:0;top:0;width:28px;height:28px;border:0;border-radius:0 0 0 10px;background:rgba(0,0,0,.62);color:#fff;display:grid;place-items:center;padding:0;cursor:pointer}.avs-thumb button svg{width:14px;height:14px}'
    + '.avs-sent{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:7px}.avs-sent img{width:92px;height:92px;object-fit:cover;border-radius:10px;display:block}.avs-sent img:only-child{width:auto;max-width:100%;height:auto;max-height:210px}'
    + '.avs-cam{position:fixed;inset:0;z-index:2147483600;background:#000;color:#fff;display:flex;flex-direction:column;font:16px/1.4 system-ui,sans-serif}.avs-cam video{flex:1;min-height:0;width:100%;object-fit:contain;background:#000}.avs-cam p{margin:0;padding:10px 16px 0;text-align:center;font-size:14px;color:#e8e8e8}.avs-row{display:flex;align-items:center;justify-content:space-evenly;padding:14px 12px calc(18px + env(safe-area-inset-bottom))}.avs-row button{width:54px;height:54px;border-radius:50%;border:1px solid rgba(255,255,255,.5);background:rgba(255,255,255,.12);color:#fff;display:grid;place-items:center;padding:0;cursor:pointer}.avs-row svg{width:24px;height:24px}.avs-row .snap{width:72px;height:72px;background:#fff;border:5px solid #e9cf8b}.avs-row .rec{width:72px;height:72px;border:5px solid #fff}.avs-row .rec i{width:34px;height:34px;border-radius:50%;background:#e5484d}.avs-row .rec.on i{border-radius:5px}.avs-row button:disabled{opacity:.4}'
    + '.avs-view{position:relative;width:100%;max-width:420px;flex:1 1 34%;min-height:120px;border-radius:20px;overflow:hidden;background:#000}.avs-view video{width:100%;height:100%;object-fit:cover;display:block}.avs-view button{position:absolute;right:10px;bottom:10px;width:44px;height:44px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;display:grid;place-items:center;padding:0;cursor:pointer}'
    + '.avs-add:focus-visible,.avs-menu button:focus-visible,.avs-thumb button:focus-visible,.avs-row button:focus-visible,.avs-view button:focus-visible{outline:3px solid #c79a3f;outline-offset:2px}';
  function style() { if (document.getElementById('avs-css')) return; var s = document.createElement('style'); s.id = 'avs-css'; s.textContent = CSS; document.head.appendChild(s); }
  function words(lang) { return TEXT[/^ckb\b/i.test(lang || '') ? 'ckb' : 'en']; }
  function button(cls, html, label, onClick) { var b = document.createElement('button'); b.type = 'button'; b.className = cls; b.innerHTML = html; b.setAttribute('aria-label', label); b.title = label; b.addEventListener('click', onClick); return b; }
  function wait(target, name, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { done(reject, new Error(name + ' timed out')); }, ms);
      function ok() { done(resolve); } function no() { done(reject, new Error('cannot open')); }
      function done(f, v) { clearTimeout(timer); target.removeEventListener(name, ok); target.removeEventListener('error', no); f(v); }
      target.addEventListener(name, ok); target.addEventListener('error', no);
    });
  }

  // ---------- Pictures ----------
  function draw(source, w, h, side, quality) {
    if (!w || !h) throw new Error('empty picture');
    var k = Math.min(1, side / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(source, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality || 0.8);
  }
  async function photo(file) {
    var url = URL.createObjectURL(file), img = new Image();
    try { var ready = wait(img, 'load', 15000); img.src = url; await ready; return draw(img, img.naturalWidth, img.naturalHeight, SIDE); }
    finally { URL.revokeObjectURL(url); }
  }
  async function video(file, stt) {
    var url = URL.createObjectURL(file), v = document.createElement('video'), images = [];
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    var hearing = sound(file, stt);
    try {
      var ready = wait(v, 'loadeddata', 20000); v.src = url; v.load(); await ready;
      if (!isFinite(v.duration)) { var known = wait(v, 'seeked', 8000); v.currentTime = 1e7; await known; } // recordings without a stated length
      var length = isFinite(v.duration) && v.duration > 0 ? v.duration : v.currentTime || 1, count = length < 3 ? 4 : MAX;
      for (var i = 0; i < count; i++) {
        var there = wait(v, 'seeked', 8000); v.currentTime = Math.min(length * (i + 0.5) / count, Math.max(0, length - 0.05));
        try { await there; images.push(draw(v, v.videoWidth, v.videoHeight, FRAME_SIDE, 0.72)); } catch (e) { if (!images.length && i > 1) throw e; }
      }
    } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
    if (!images.length) throw new Error('no pictures');
    return { images: images, sound: await hearing };
  }
  // What is said in the first 45 seconds of a video, through Aiva's own speech recogniser. '' when there is nothing to hear.
  async function sound(file, stt) {
    var Ctx = window.AudioContext || window.webkitAudioContext, Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!stt || !Ctx || !Off || file.size > 60e6) return '';
    var ctx = null;
    try {
      ctx = new Ctx();
      var data = await file.arrayBuffer(), heard = await new Promise(function (ok, no) { var p = ctx.decodeAudioData(data, ok, no); if (p && p.then) p.then(ok, no); });
      var n = Math.floor(Math.min(heard.duration, 44) * 16000); if (n < 8000) return '';
      var off = new Off(1, n, 16000), src = off.createBufferSource(); src.buffer = heard; src.connect(off.destination); src.start();
      var pcm = (await off.startRendering()).getChannelData(0), loud = 0, wav = new DataView(new ArrayBuffer(44 + n * 2));
      for (var i = 0; i < n; i++) { var s = Math.max(-1, Math.min(1, pcm[i])); if (Math.abs(s) > loud) loud = Math.abs(s); wav.setInt16(44 + i * 2, s * 32767, true); }
      if (loud < 0.02) return '';
      [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']].forEach(function (p) { for (var j = 0; j < p[1].length; j++) wav.setUint8(p[0] + j, p[1].charCodeAt(j)); });
      [[4, 36 + n * 2], [16, 16], [24, 16000], [28, 32000], [40, n * 2]].forEach(function (p) { wav.setUint32(p[0], p[1], true); });
      wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
      var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 15000);
      try { var r = await fetch(stt + '?lang=auto', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav.buffer, signal: stop.signal }); return r.ok ? String((await r.json()).text || '').slice(0, 3000) : ''; }
      finally { clearTimeout(timer); }
    } catch (e) { return ''; } finally { if (ctx && ctx.close) ctx.close().catch(function () {}); }
  }

  // ---------- Camera ----------
  function cameraProblem(e, t) { return e && e.name === 'SlowCamera' ? t.slow : e && /NotAllowed|Security/.test(e.name) ? t.denied : e && /NotFound|Overconstrained/.test(e.name) ? t.none : t.used; }
  function Camera(el) {
    var stream = null, facing = 'environment', run = 0;
    function stop() { run++; if (stream) stream.getTracks().forEach(function (k) { k.stop(); }); stream = null; el.srcObject = null; }
    async function start() {
      stop(); var mine = run;
      var s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } })
        .catch(function (e) { if (/NotAllowed|Security|NotFound/.test(e && e.name)) throw e; return navigator.mediaDevices.getUserMedia({ audio: false, video: true }); }); // some phones refuse the wished size
      if (mine !== run) { s.getTracks().forEach(function (k) { k.stop(); }); return; }
      stream = s; el.srcObject = s;
      // Safari may never answer play(), so the picture itself is what is waited for.
      var played = el.play(); if (played && played.catch) played.catch(function () {});
      for (var i = 0; i < 80 && mine === run && !el.videoWidth; i++) { if (i === 20 || i === 45) { var again = el.play(); if (again && again.catch) again.catch(function () {}); } await new Promise(function (ok) { setTimeout(ok, 100); }); }
      if (mine === run && !el.videoWidth) { stop(); var slow = new Error('no picture'); slow.name = 'SlowCamera'; throw slow; }
    }
    el.muted = true; el.playsInline = true; el.setAttribute('playsinline', ''); el.autoplay = true;
    return { start: start, stop: stop, flip: function () { facing = facing === 'environment' ? 'user' : 'environment'; return start(); },
      shot: function (side, q) { return stream && el.videoWidth ? draw(el, el.videoWidth, el.videoHeight, side, q) : ''; } };
  }
  /* The full-screen camera. done({kind, images}) is called once, after a photo or a recording; nothing is called on closing. */
  function openCamera(o) {
    style();
    var t = words(o.lang), before = document.activeElement, box = document.createElement('section'), v = document.createElement('video'), note = document.createElement('p'), bar = document.createElement('div');
    var cam = Camera(v), frames = null, tick = null, began = 0, closed = false;
    box.className = 'avs-cam'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', t.camera); box.setAttribute('translate', 'no');
    note.setAttribute('role', 'status'); note.dir = 'auto'; note.textContent = t.opening; bar.className = 'avs-row';
    function close() { if (closed) return; closed = true; clearInterval(tick); cam.stop(); box.remove(); document.removeEventListener('keydown', key, true); document.removeEventListener('visibilitychange', hidden); if (before && before.focus) before.focus(); }
    function finish(kind, images) { close(); if (images.length) o.done({ kind: kind, images: images }); }
    function key(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }
    function hidden() { if (document.hidden) close(); }
    function endClip() { var all = frames || [], few = []; clearInterval(tick); for (var i = 0; i < Math.min(MAX, all.length); i++) few.push(all[Math.floor(i * all.length / Math.min(MAX, all.length))]); finish('video', few); }
    var snap = button('snap', '', t.snap, function () { var p = cam.shot(SIDE); if (p) finish('photo', [p]); });
    var rec = button('rec', '<i></i>', t.rec, function () {
      if (frames) return endClip();
      frames = []; began = Date.now(); rec.classList.add('on'); rec.setAttribute('aria-label', t.stop); snap.disabled = flip.disabled = true;
      var take = function () { var p = cam.shot(FRAME_SIDE, 0.72); if (p) frames.push(p); var left = Math.ceil((CLIP_MS - 1000 - (Date.now() - began)) / 1000); note.textContent = '● ' + Math.max(0, left) + ' s'; if (left <= 0) endClip(); };
      take(); tick = setInterval(take, 1000);
    });
    var flip = button('', I.flip, t.flip, function () { cam.flip().catch(fail); });
    function fail(e) { if (closed) return; note.textContent = cameraProblem(e, t); snap.disabled = rec.disabled = flip.disabled = true; }
    (o.film ? [button('', I.x, t.close, close), rec, flip] : [button('', I.x, t.close, close), snap, flip]).forEach(function (b) { bar.appendChild(b); });
    box.append(v, note, bar); (o.mount || document.body).appendChild(box);
    document.addEventListener('keydown', key, true); document.addEventListener('visibilitychange', hidden);
    (o.film ? rec : snap).focus({ preventScroll: true }); snap.disabled = rec.disabled = true; cam.start().then(function () { if (!closed) { snap.disabled = rec.disabled = false; note.textContent = o.film ? t.hintFilm : t.hint; } }, fail);
    return { close: close };
  }
  /* The camera inside Live Voice: keeps the last few seconds, so Aiva knows what was shown while the user was speaking. */
  function view(holder, lang) {
    style();
    var t = words(lang), box = document.createElement('div'), v = document.createElement('video'), cam = Camera(v), recent = [], timer = null;
    box.className = 'avs-view'; box.append(v, button('', I.flip, t.flip, function () { recent = []; cam.flip().catch(function () {}); }));
    return {
      start: async function () {
        holder.appendChild(box);
        try { await cam.start(); } catch (e) { box.remove(); throw new Error(cameraProblem(e, t)); }
        timer = setInterval(function () { if (document.hidden) return; var p = cam.shot(FRAME_SIDE, 0.7); if (p) { recent.push(p); recent = recent.slice(-2); } }, 1500);
      },
      frames: function () { var now = cam.shot(SIDE, 0.75); return recent.concat(now ? [now] : []); },
      stop: function () { clearInterval(timer); cam.stop(); box.remove(); recent = []; }
    };
  }

  // ---------- The + button, its menu and the pictures waiting to be sent ----------
  function setup(o) {
    style();
    var items = [], busy = 0, menu = document.createElement('div'), strip = document.createElement('div'), file = document.createElement('input'), foot = o.form.parentNode;
    var t = function () { return words(o.lang()); };
    file.type = 'file'; file.accept = 'image/*,video/*'; file.multiple = true; file.hidden = true; file.className = 'avs-file'; file.tabIndex = -1; file.setAttribute('aria-hidden', 'true');
    menu.className = 'avs-menu'; menu.hidden = true; strip.className = 'avs-strip'; strip.hidden = true;
    var add = button('avs-add', I.plus, t().add, function () { menu.hidden ? showMenu() : hideMenu(); });
    add.setAttribute('aria-haspopup', 'true'); add.setAttribute('aria-expanded', 'false');
    function hideMenu() { menu.hidden = true; add.setAttribute('aria-expanded', 'false'); }
    function choice(svg, label, go) { var b = button('', svg, label, function () { hideMenu(); go(); }); b.appendChild(document.createElement('span')).textContent = label; menu.appendChild(b); return b; }
    function showMenu() {
      menu.textContent = '';
      var first = choice(I.photo, t().pick, function () { file.value = ''; file.click(); });
      if (canCamera) {
        var shoot = function (film) { openCamera({ film: film, lang: o.lang(), mount: o.mount, done: function (s) { put(s); } }); };
        choice(I.camera, t().camera, function () { shoot(false); });
        choice(I.film, t().film, function () { shoot(true); });
        if (o.live) choice(I.eye, t().live, o.live);
      }
      menu.hidden = false; add.setAttribute('aria-expanded', 'true'); first.focus();
    }
    function put(item) {
      // One video, or up to eight photos.
      if (item.kind === 'video') items = [item];
      else { items = items.filter(function (i) { return i.kind === 'photo'; }); if (items.length >= MAX) { o.note(t().full); return; } items.push(item); }
      paint();
    }
    function paint() {
      strip.textContent = '';
      items.forEach(function (item) {
        var d = document.createElement('div'), img = new Image(); d.className = 'avs-thumb'; img.src = item.images[0]; img.alt = ''; d.appendChild(img);
        if (item.kind === 'video') d.appendChild(document.createElement('i')).textContent = '▶';
        d.appendChild(button('', I.x, t().remove, function () { items.splice(items.indexOf(item), 1); paint(); }));
        strip.appendChild(d);
      });
      if (busy) strip.appendChild(document.createElement('span')).textContent = t().reading;
      strip.hidden = !items.length && !busy; o.changed();
    }
    async function files(list) {
      busy++; paint();
      for (var f of Array.prototype.slice.call(list, 0, MAX)) {
        try {
          if (/^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name || '')) put(Object.assign({ kind: 'video' }, await video(f, o.stt)));
          else if (/^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name || '')) put({ kind: 'photo', images: [await photo(f)] });
          else o.note(t().type);
        } catch (e) { o.note(t().bad); }
      }
      busy--; paint();
    }
    file.addEventListener('change', function () { files(file.files); });
    o.input.addEventListener('paste', function (e) {
      var pasted = Array.prototype.filter.call(e.clipboardData && e.clipboardData.files || [], function (f) { return /^(image|video)\//.test(f.type); });
      if (pasted.length) { e.preventDefault(); files(pasted); }
    });
    foot.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); hideMenu(); add.focus(); } });
    document.addEventListener('click', function (e) { if (!menu.hidden && !menu.contains(e.target) && !add.contains(e.target)) hideMenu(); });
    if (getComputedStyle(foot).position === 'static') foot.style.position = 'relative';
    o.form.insertBefore(add, o.form.firstChild); foot.insertBefore(strip, o.form); foot.append(menu, file);
    return {
      ready: function () { return items.length > 0 && !busy; }, busy: function () { return busy > 0; }, disable: function (on) { add.disabled = on; if (on) hideMenu(); },
      clear: function () { items = []; paint(); },
      take: function () {
        if (!items.length || busy) return null;
        var out = items[0].kind === 'video' ? items[0] : { kind: 'photo', images: items.map(function (i) { return i.images[0]; }) };
        items = []; paint();
        return fit(out);
      },
      question: function (seen) { return seen.kind === 'video' ? t().video : t().what; }
    };
  }
  /* Keeps a request small enough: drops every second picture of a video, or the last photos. */
  function fit(seen) {
    var images = seen.images.slice();
    while (images.length > 1 && images.reduce(function (n, i) { return n + i.length; }, 0) > BYTES) images = seen.kind === 'video' ? images.filter(function (_, i) { return i % 2 === 0; }) : images.slice(0, -1);
    return Object.assign({}, seen, { images: images });
  }
  function sent(images) { style(); var d = document.createElement('div'); d.className = 'avs-sent'; images.forEach(function (src) { var i = new Image(); i.src = src; i.alt = ''; d.appendChild(i); }); return d; }
  window.AivaSee = { setup: setup, view: view, camera: openCamera, sent: sent, fit: fit, icon: I.film, canCamera: canCamera };
})();
