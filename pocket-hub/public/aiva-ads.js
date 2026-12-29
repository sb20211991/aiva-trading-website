/* Aiva AI: "Stop ads" guide (aiva-ai.js opens it). A web page can never change a phone's settings, so Aiva gives the exact steps for this
   device and then really checks the result. The check asks for a few well-known ad files (nothing is run) and sees whether the device blocks them. */
(function () {
  'use strict';
  var HOST = 'dns.adguard-dns.com', PAGE = 'https://adguard-dns.io/en/public-dns.html';
  var PROBES = [
    'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',
    'https://securepubads.g.doubleclick.net/tag/js/gpt.js',
    'https://googleads.g.doubleclick.net/pagead/id',
    'https://c.amazon-adsystem.com/aax2/apstag.js',
    'https://static.ads-twitter.com/uwt.js'
  ];
  var T = {
    en: {
      dir: 'ltr', say: 'Let’s stop the ads on your device. Follow step 1 first, because it blocks most ads in apps and websites. Then tap **Check if ads are blocked**.',
      again: 'Open [Stop ads](#stopads) again at any time.', which: 'Your device', ios: 'iPhone or iPad', android: 'Android', pc: 'Computer',
      copy: 'Copy the address', copied: 'Copied', open: 'Open the free AdGuard DNS page', check: 'Check if ads are blocked', checking: 'Checking…',
      yes: '✅ Ads are being blocked on this device ({n} of {t} ad servers blocked).', part: '🟡 Partly blocked ({n} of {t} ad servers). Close and reopen your browser, then check again.',
      no: '❌ Ads are not blocked yet ({n} of {t} ad servers blocked). Finish step 1, close and reopen your browser, then check again.', off: 'I could not check. Make sure you are online and try again.',
      steps: {
        android: [
          ['Block most ads in apps and websites', 'Open Settings and search for **Private DNS** (often under Network & internet, or Connections > More connection settings on Samsung). Choose **Private DNS provider hostname**, paste the address below and tap Save.', 'copy'],
          ['Stop pop-ups and website notifications', 'In Chrome tap ⋮ > Settings > Site settings. Turn off **Pop-ups and redirects**, turn on blocking for **Intrusive ads**, then open **Notifications** and block any site you do not know.'],
          ['Remove the app that shows ads', 'If ads appear on your home screen or over other apps, go to Settings > Apps and uninstall apps you do not recognise, starting with the newest. Then open Play Store > your picture > Play Protect > Scan.'],
          ['Stop ads that follow you', 'Settings > Security & privacy > Privacy > Ads > **Delete advertising ID**.']
        ],
        ios: [
          ['Block most ads in apps and Safari', 'Open the page below **in Safari**, choose iOS, and download the configuration profile for the Default server. Then open Settings > **Profile Downloaded** > Install.', 'open'],
          ['Stop pop-ups', 'Settings > Apps > Safari (on older iPhones: Settings > Safari). Turn on **Block Pop-ups** and **Fraudulent Website Warning**.'],
          ['Remove spam calendars and alerts', 'If ads appear as calendar events: Calendar > Calendars > ⓘ beside the unknown calendar > Unsubscribe. For app alerts: Settings > Notifications, and turn off the app.'],
          ['Stop ads that follow you', 'Settings > Privacy & Security > Tracking: turn off **Allow Apps to Request to Track**. Then Privacy & Security > Apple Advertising: turn off **Personalised Ads**.']
        ],
        pc: [
          ['Block most ads', 'Open the page below, choose Windows or macOS and follow the steps for the Default server.', 'open'],
          ['Stop pop-ups and website notifications', 'In Chrome or Edge open Settings > Privacy and security > Site settings. Block **Pop-ups and redirects**, and remove unknown sites under **Notifications**.'],
          ['Remove what shows the ads', 'Remove browser extensions and programs you do not recognise, then restart the computer.']
        ]
      },
      notes: ['Some ads stay: YouTube, Facebook, Instagram and TikTok send ads from the same servers as their videos and posts.', 'Hotel or airport Wi-Fi login page not opening, or an app not working? Switch step 1 off (Android: Private DNS > Automatic. iPhone: Settings > General > VPN & Device Management > DNS > Automatic), then turn it back on later.', 'AdGuard is a separate company. Its servers look up the website addresses your device visits. Aiva cannot change your settings and never asks for your passcode.', 'The check contacts well-known ad servers from your device. No ad is shown.']
    },
    ar: {
      dir: 'rtl', say: 'لنوقف الإعلانات على جهازك. ابدأ بالخطوة 1 لأنها تحجب معظم الإعلانات في التطبيقات والمواقع، ثم اضغط **تحقق من حجب الإعلانات**.',
      again: 'يمكنك فتح [إيقاف الإعلانات](#stopads) في أي وقت.', which: 'جهازك', ios: 'آيفون أو آيباد', android: 'أندرويد', pc: 'كمبيوتر',
      copy: 'انسخ العنوان', copied: 'تم النسخ', open: 'افتح صفحة AdGuard DNS المجانية', check: 'تحقق من حجب الإعلانات', checking: 'جارٍ التحقق…',
      yes: '✅ الإعلانات محجوبة على هذا الجهاز (تم حجب {n} من {t} من خوادم الإعلانات).', part: '🟡 الحجب جزئي ({n} من {t}). أغلق المتصفح وافتحه من جديد ثم تحقق مرة أخرى.',
      no: '❌ الإعلانات غير محجوبة بعد ({n} من {t}). أكمل الخطوة 1، وأغلق المتصفح وافتحه من جديد، ثم تحقق مرة أخرى.', off: 'تعذر التحقق. تأكد من اتصالك بالإنترنت وحاول مرة أخرى.',
      steps: {
        android: [
          ['حجب معظم الإعلانات في التطبيقات والمواقع', 'افتح الإعدادات وابحث عن **نظام أسماء النطاقات الخاص (Private DNS)**. اختر **اسم مضيف مزوّد DNS الخاص**، والصق العنوان أدناه ثم اضغط حفظ.', 'copy'],
          ['إيقاف النوافذ المنبثقة وإشعارات المواقع', 'في Chrome اضغط ⋮ > الإعدادات > إعدادات الموقع. أوقف **النوافذ المنبثقة وعمليات إعادة التوجيه**، واحظر **الإعلانات المزعجة**، ثم افتح **الإشعارات** واحظر أي موقع لا تعرفه.'],
          ['إزالة التطبيق الذي يعرض الإعلانات', 'إذا ظهرت الإعلانات على الشاشة الرئيسية أو فوق التطبيقات، افتح الإعدادات > التطبيقات واحذف التطبيقات التي لا تعرفها بدءاً بالأحدث. ثم افتح متجر Play > صورتك > Play Protect > فحص.'],
          ['إيقاف الإعلانات التي تتبعك', 'الإعدادات > الأمان والخصوصية > الخصوصية > الإعلانات > **حذف المعرّف الإعلاني**.']
        ],
        ios: [
          ['حجب معظم الإعلانات في التطبيقات وSafari', 'افتح الصفحة أدناه **في Safari**، واختر iOS، ونزّل ملف التعريف للخادم الافتراضي (Default). ثم افتح الإعدادات > **تم تنزيل ملف التعريف** > تثبيت.', 'open'],
          ['إيقاف النوافذ المنبثقة', 'الإعدادات > التطبيقات > Safari (في الأجهزة الأقدم: الإعدادات > Safari). شغّل **حظر النوافذ المنبثقة** و**التحذير من المواقع الاحتيالية**.'],
          ['إزالة التقويمات والتنبيهات المزعجة', 'إذا ظهرت الإعلانات كأحداث في التقويم: التقويم > التقويمات > ⓘ بجانب التقويم المجهول > إلغاء الاشتراك. لتنبيهات التطبيقات: الإعدادات > الإشعارات، ثم أوقف التطبيق.'],
          ['إيقاف الإعلانات التي تتبعك', 'الإعدادات > الخصوصية والأمن > التتبع: أوقف **السماح للتطبيقات بطلب التتبع**. ثم الخصوصية والأمن > إعلانات Apple: أوقف **الإعلانات المخصصة**.']
        ],
        pc: [
          ['حجب معظم الإعلانات', 'افتح الصفحة أدناه، واختر Windows أو macOS واتبع خطوات الخادم الافتراضي (Default).', 'open'],
          ['إيقاف النوافذ المنبثقة وإشعارات المواقع', 'في Chrome أو Edge افتح الإعدادات > الخصوصية والأمان > إعدادات الموقع. احظر **النوافذ المنبثقة**، واحذف المواقع المجهولة من **الإشعارات**.'],
          ['إزالة مصدر الإعلانات', 'احذف إضافات المتصفح والبرامج التي لا تعرفها، ثم أعد تشغيل الكمبيوتر.']
        ]
      },
      notes: ['ستبقى بعض الإعلانات: YouTube وFacebook وInstagram وTikTok ترسل الإعلانات من نفس خوادم المحتوى.', 'لا تفتح صفحة دخول Wi-Fi في الفندق أو المطار، أو لا يعمل تطبيق؟ أوقف الخطوة 1 مؤقتاً (أندرويد: Private DNS > تلقائي. آيفون: الإعدادات > عام > VPN وإدارة الجهاز > DNS > تلقائي) ثم أعد تشغيلها لاحقاً.', 'AdGuard شركة مستقلة، وخوادمها تبحث عن عناوين المواقع التي يزورها جهازك. لا تستطيع آيفا تغيير إعداداتك ولا تطلب رمز جهازك أبداً.', 'يتصل التحقق بخوادم إعلانات معروفة من جهازك، ولا يعرض أي إعلان.']
    },
    ckb: {
      dir: 'rtl', say: 'با ڕیکلامەکانی سەر ئامێرەکەت ڕابگرین. سەرەتا هەنگاوی 1 بکە، چونکە زۆربەی ڕیکلامەکانی ناو ئەپ و ماڵپەڕەکان دەگرێت. پاشان دەست بنێ بە **بپشکنە ئایا ڕیکلام گیراوە**.',
      again: 'هەر کاتێک ویستت [ڕاگرتنی ڕیکلام](#stopads) بکەرەوە.', which: 'ئامێرەکەت', ios: 'ئایفۆن یان ئایپاد', android: 'ئەندرۆید', pc: 'کۆمپیوتەر',
      copy: 'ناونیشانەکە کۆپی بکە', copied: 'کۆپی کرا', open: 'پەڕەی خۆڕایی AdGuard DNS بکەرەوە', check: 'بپشکنە ئایا ڕیکلام گیراوە', checking: 'دەپشکنرێت…',
      yes: '✅ ڕیکلام لەسەر ئەم ئامێرە گیراوە ({n} لە {t} سێرڤەری ڕیکلام).', part: '🟡 بەشێکی گیراوە ({n} لە {t}). وێبگەڕەکەت دابخە و بیکەرەوە، پاشان دووبارە بپشکنە.',
      no: '❌ هێشتا ڕیکلام نەگیراوە ({n} لە {t}). هەنگاوی 1 تەواو بکە، وێبگەڕەکەت دابخە و بیکەرەوە، پاشان دووبارە بپشکنە.', off: 'نەتوانرا بپشکنرێت. دڵنیابە ئینتەرنێتت هەیە و دووبارە هەوڵ بدەرەوە.',
      steps: {
        android: [
          ['گرتنی زۆربەی ڕیکلامەکانی ئەپ و ماڵپەڕ', 'ڕێکخستنەکان (Settings) بکەرەوە و بگەڕێ بۆ **Private DNS**. **Private DNS provider hostname** هەڵبژێرە، ئەو ناونیشانەی خوارەوە دابنێ و Save دابگرە.', 'copy'],
          ['ڕاگرتنی پەنجەرەی کتوپڕ و ئاگادارکردنەوەی ماڵپەڕ', 'لە Chrome دا ⋮ > Settings > Site settings بکەرەوە. **Pop-ups and redirects** بکوژێنەوە، **Intrusive ads** بلۆک بکە، پاشان لە **Notifications** هەر ماڵپەڕێک نایناسیت بلۆکی بکە.'],
          ['سڕینەوەی ئەو ئەپەی ڕیکلام پیشان دەدات', 'ئەگەر ڕیکلام لەسەر شاشەی سەرەکی یان سەر ئەپەکانی تر دەردەکەوێت، بڕۆ بۆ Settings > Apps و ئەو ئەپانە بسڕەوە کە نایانناسیت، لە نوێترینەوە دەست پێ بکە. پاشان Play Store > وێنەکەت > Play Protect > Scan.'],
          ['ڕاگرتنی ئەو ڕیکلامانەی بەدواتدا دێن', 'Settings > Security & privacy > Privacy > Ads > **Delete advertising ID**.']
        ],
        ios: [
          ['گرتنی زۆربەی ڕیکلامەکانی ئەپ و Safari', 'ئەم پەڕەیەی خوارەوە **لە Safari** بکەرەوە، iOS هەڵبژێرە و پڕۆفایلی سێرڤەری Default دابەزێنە. پاشان Settings > **Profile Downloaded** > Install.', 'open'],
          ['ڕاگرتنی پەنجەرەی کتوپڕ', 'Settings > Apps > Safari (لە ئایفۆنی کۆنتر: Settings > Safari). **Block Pop-ups** و **Fraudulent Website Warning** هەڵبکە.'],
          ['سڕینەوەی ڕۆژمێر و ئاگادارکردنەوەی سپام', 'ئەگەر ڕیکلام وەک ڕووداو لە ڕۆژمێردا دەردەکەوێت: Calendar > Calendars > ⓘ لای ڕۆژمێرە نەناسراوەکە > Unsubscribe. بۆ ئەپەکان: Settings > Notifications و ئەپەکە بکوژێنەوە.'],
          ['ڕاگرتنی ئەو ڕیکلامانەی بەدواتدا دێن', 'Settings > Privacy & Security > Tracking: **Allow Apps to Request to Track** بکوژێنەوە. پاشان Privacy & Security > Apple Advertising: **Personalised Ads** بکوژێنەوە.']
        ],
        pc: [
          ['گرتنی زۆربەی ڕیکلامەکان', 'ئەم پەڕەیەی خوارەوە بکەرەوە، Windows یان macOS هەڵبژێرە و هەنگاوەکانی سێرڤەری Default جێبەجێ بکە.', 'open'],
          ['ڕاگرتنی پەنجەرەی کتوپڕ و ئاگادارکردنەوەی ماڵپەڕ', 'لە Chrome یان Edge دا Settings > Privacy and security > Site settings بکەرەوە. **Pop-ups and redirects** بلۆک بکە و ماڵپەڕە نەناسراوەکان لە **Notifications** لاببە.'],
          ['سڕینەوەی سەرچاوەی ڕیکلام', 'ئەو پێوەکراو و بەرنامانەی نایانناسیت بیانسڕەوە، پاشان کۆمپیوتەرەکە دووبارە هەڵبکەرەوە.']
        ]
      },
      notes: ['هەندێک ڕیکلام دەمێننەوە: YouTube، Facebook، Instagram و TikTok ڕیکلام لە هەمان سێرڤەری ڤیدیۆ و پۆستەکانیانەوە دەنێرن.', 'پەڕەی چوونەژوورەوەی Wi-Fi ی هوتێل یان فڕۆکەخانە ناکرێتەوە، یان ئەپێک کار ناکات؟ هەنگاوی 1 بکوژێنەوە (ئەندرۆید: Private DNS > Automatic. ئایفۆن: Settings > General > VPN & Device Management > DNS > Automatic) و دواتر هەڵیبکەرەوە.', 'AdGuard کۆمپانیایەکی جیاوازە و سێرڤەرەکانی ناونیشانی ئەو ماڵپەڕانە دەدۆزنەوە کە ئامێرەکەت سەردانیان دەکات. ئایڤا ناتوانێت ڕێکخستنەکانت بگۆڕێت و هەرگیز داوای کۆدی ئامێرەکەت ناکات.', 'پشکنینەکە لە ئامێرەکەتەوە پەیوەندی بە سێرڤەرە ناسراوەکانی ڕیکلامەوە دەکات. هیچ ڕیکلامێک پیشان نادرێت.']
    }
  };
  function pick(code) { var c = String(code || '').toLowerCase().split('-')[0]; return T[c] ? c : 'en'; }
  function device() {
    var ua = navigator.userAgent || '';
    if (/android/i.test(ua)) return 'android';
    if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    return 'pc';
  }
  function node(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function rich(n, text) { String(text).split('**').forEach(function (part, i) { n.appendChild(i % 2 ? node('strong', '', part) : document.createTextNode(part)); }); return n; }
  // true = blocked, false = reachable, null = no answer in time.
  function probe(url) {
    return new Promise(function (resolve) {
      var abort = new AbortController(), late = false, timer = setTimeout(function () { late = true; abort.abort(); }, 7000);
      fetch(url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: abort.signal })
        .then(function () { resolve(false); }, function () { resolve(late ? null : true); }).finally(function () { clearTimeout(timer); });
    });
  }
  async function test() {
    // Being offline must never look like "ads are blocked".
    var online = function () { return fetch('/api/aiva-ai', { cache: 'no-store' }).then(function (r) { return r.ok; }, function () { return false; }); };
    if (!await online()) return { state: 'off' };
    var known = (await Promise.all(PROBES.map(probe))).filter(function (r) { return r !== null; });
    if (known.length < 3 || !await online()) return { state: 'off' };
    var n = known.filter(Boolean).length;
    return { state: n >= known.length - 1 ? 'yes' : n > 1 ? 'part' : 'no', n: n, t: known.length };
  }
  function card(code) {
    var L = pick(code), t = T[L], now = device(), box = node('div', 'aai-ads');
    box.dir = t.dir; box.lang = L;
    var tabs = node('div', 'aai-ads-tabs'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', t.which);
    var list = node('ol', 'aai-ads-steps');
    function draw() {
      tabs.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.dev === now)); });
      list.replaceChildren();
      t.steps[now].forEach(function (s) {
        var li = node('li'); li.appendChild(node('strong', '', s[0])); li.appendChild(rich(node('p'), s[1]));
        if (s[2] === 'copy') {
          var code = node('code', 'aai-ads-host', HOST), copy = node('button', 'aai-chip', t.copy);
          code.dir = 'ltr'; copy.type = 'button';
          copy.addEventListener('click', function () {
            Promise.resolve().then(function () { return navigator.clipboard.writeText(HOST); }).then(function () { copy.textContent = t.copied; setTimeout(function () { copy.textContent = t.copy; }, 2000); }, function () { var r = document.createRange(); r.selectNodeContents(code); var s = getSelection(); s.removeAllRanges(); s.addRange(r); });
          });
          li.appendChild(code); li.appendChild(copy);
        }
        if (s[2] === 'open') { var a = node('a', 'aai-chip aai-ads-open', t.open); a.href = PAGE; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.appendChild(a); }
        list.appendChild(li);
      });
    }
    ['ios', 'android', 'pc'].forEach(function (d) { var b = node('button', 'aai-mode', t[d]); b.type = 'button'; b.dataset.dev = d; b.addEventListener('click', function () { now = d; draw(); }); tabs.appendChild(b); });
    var check = node('button', 'aai-chip aai-ads-check', t.check), out = node('p', 'aai-ads-result');
    check.type = 'button'; out.setAttribute('role', 'status');
    check.addEventListener('click', async function () {
      check.disabled = true; out.textContent = t.checking;
      var r; try { r = await test(); } catch (e) { r = { state: 'off' }; }
      out.dataset.state = r.state; out.textContent = t[r.state].replace('{n}', r.n).replace('{t}', r.t); check.disabled = false;
    });
    var notes = node('ul', 'aai-ads-notes'); t.notes.forEach(function (x) { notes.appendChild(node('li', '', x)); });
    [tabs, list, check, out, notes].forEach(function (n) { box.appendChild(n); });
    draw();
    return box;
  }
  window.AivaAds = { card: card, test: test, device: device, say: function (code) { var t = T[pick(code)]; return t.say + '\n\n' + t.again; }, languages: Object.keys(T) };
})();
