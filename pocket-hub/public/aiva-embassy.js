/* Lost passport: the traveller's own embassies and consulates in the country they are in (Emergency section).
   Saved list: /embassies/<nationality>.json (see scripts/build-embassies.mjs). Current contacts: /api/emergency/embassies.
   Values are shown only when a source publishes them; a missing phone or email is said to be missing, never guessed. */
(() => {
  const el = (id) => document.getElementById(id), esc = (s) => escapeHTML(String(s ?? ''));
  /* Territories whose passports are issued by another state. */
  const STATE = {}; Object.entries({ GB: 'AI BM IO KY FK GI GG IM JE MS PN SH GS TC VG', US: 'AS GU MP PR UM VI', NL: 'AW CW SX BQ', FR: 'GP MQ GF RE YT NC PF PM WF BL MF TF', DK: 'GL FO', AU: 'NF CX CC HM', NZ: 'TK NU CK', CN: 'HK MO', FI: 'AX', NO: 'SJ BV' })
    .forEach(([s, l]) => l.split(' ').forEach((c) => { STATE[c] = s; }));
  const FINDER = {
    GB: 'https://www.gov.uk/world/embassies',
    US: 'https://www.usembassy.gov/',
    IQ: 'https://mofa.gov.iq/',
    TR: 'https://www.mfa.gov.tr/turkish-representations.en.mfa',
    DE: 'https://www.auswaertiges-amt.de/en/about-us/auslandsvertretungen',
    FR: 'https://www.diplomatie.gouv.fr/en/the-ministry-and-its-network/representations-abroad/',
    IN: 'https://www.mea.gov.in/indian-missions-abroad-new.htm',
    CN: 'https://www.fmprc.gov.cn/eng/wjb_663304/zwjg_665342/'
  };
  const I18N = {
    en: {
      dir: 'ltr',
      title: '🛂 Lost passport: contact your embassy',
      desc: "Choose your nationality and the country you are in. Aiva lists your country's embassies and consulates there, with phone, email, website and directions where they are published.",
      natLbl: 'Your passport', hostLbl: 'Country you are in now',
      natOpt: 'Choose your nationality', hostOpt: 'Choose a country',
      findBtn: 'Find my embassy', locateBtn: '📍 Use my location',
      quickTitle: 'Quick help if you lost your passport',
      quick: { police: '👮 Police stations', numbers: '🆘 Local emergency numbers', pharmacy: '💊 Pharmacies', health: '🏥 Hospitals & A&E', stay: '🛏️ Emergency stay', essentials: '🏧 Cash & food', photo: '📸 Passport photo & print', translate: '🗣️ Translate "I lost my passport"', share: '📤 Share my location' },
      shareCopied: 'Location link copied to clipboard.',
      shareNeedLoc: 'Finding your location to share…',
      translatePhrase: 'I have lost my passport. Please help me find the nearest police station or my embassy.',
      stepsTitle: 'What to do when your passport is lost or stolen',
      steps: [
        'If you are in danger, call the local emergency number first.',
        'Report it to the local police and ask for a written report or reference number. Many embassies and insurers ask for it.',
        'Contact your embassy or consulate, report the passport lost, and ask for an <b>emergency passport or travel document</b>. Say when you need to travel.',
        'Ask what to bring, the fee and whether you need an appointment. Usually: passport photos, any ID or passport copy, the police report and your travel booking.',
        'Before you fly, check that your airline and every country on your route accept the emergency document, and whether you need a new visa or exit permit.'
      ],
      types: { embassy: 'Embassy', 'high commission': 'High Commission', 'apostolic nunciature': 'Apostolic Nunciature', 'consulate general': 'Consulate General', consulate: 'Consulate', 'honorary consulate': 'Honorary Consulate', 'representative office': 'Representative office' },
      of: (t, n) => `${t} of ${n}`,
      away: (d) => `${d} away`,
      listedAs: (n) => `Listed as: ${n}`,
      hours: (h) => `Listed hours: ${h}`,
      emergency: (p) => `🆘 Emergency ${p}`,
      officialWeb: 'Official website',
      contactPage: '📇 Official contact page',
      map: '🗺️ Map',
      searchOfficial: '🔎 Search official contact',
      noPhone: 'Phone number not published in the open data. Check the official website.',
      noEmail: 'Email address not published in the open data.',
      notConfirmed: 'Not confirmed by the latest check. It may have moved or closed.',
      honorary: 'Honorary consulates often cannot issue passports. Call first.',
      officialFinder: (n) => `Official ${n} embassy finder`,
      searchMinistry: '🔎 Search your foreign ministry',
      chooseBoth: 'Choose your passport and the country you are in.',
      ownCountry: (h) => `You are in ${h}, where your own passport office can help. Embassies are only for travellers abroad.`,
      finding: 'Finding your embassy…',
      locating: 'Finding your location…',
      noCountry: 'Your country could not be identified. Choose it from the list.',
      locatedIn: (h) => `You are in ${h}. Now choose your nationality.`,
      offlineSaved: 'You are offline. This is the list saved on your phone.',
      savedOn: (d) => `Saved ${d}.`,
      loadFail: 'The embassy list could not be loaded. Check your connection and try again.',
      countryFail: 'The country list could not be loaded. Reload Aiva and try again.',
      count: (n, nat, host) => `${n} ${n === 1 ? 'office' : 'offices'} of ${nat} in ${host}.`,
      checking: 'Checking for the latest phone numbers…',
      savedState: 'Saved list.',
      checkedAt: (t) => `Checked ${t}.`,
      savedUnavailable: (d) => `Saved list${d ? ' from ' + d : ''}; the live check is not available right now.`,
      noOfficeCovers: (nat, host) => `No office of ${nat} is listed in ${host}. These embassies are recorded as responsible for it.`,
      noOfficeNear: (nat, host, hasNear) => `No office of ${nat} is listed in ${host}.` + (hasNear ? ' These are the nearest in other countries. Ask them who can help you.' : ' Contact your foreign ministry.'),
      sourceTail: 'Sources: official embassy websites, Wikidata and © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL). Confirm details with the embassy before you travel there.'
    },
    ar: {
      dir: 'rtl',
      title: '🛂 فقدان جواز السفر: تواصل مع سفارتك',
      desc: 'اختر جنسيتك والبلد الذي تتواجد فيه الآن. تعرض آيفا سفارات وقنصليات بلدك مع الهاتف والبريد الإلكتروني والموقع الرسمي والاتجاهات عند توفرها.',
      natLbl: 'جواز سفرك (الجنسية)', hostLbl: 'البلد الذي تتواجد فيه الآن',
      natOpt: 'اختر جنسيتك', hostOpt: 'اختر البلد',
      findBtn: 'ابحث عن سفارتي', locateBtn: '📍 استخدم موقعي',
      quickTitle: 'مساعدة سريعة عند فقدان جواز السفر',
      quick: { police: '👮 مراكز الشرطة القريبة', numbers: '🆘 أرقام الطوارئ المحلية', pharmacy: '💊 صيدليات قريبة', health: '🏥 مستشفيات وطوارئ', stay: '🛏️ سكن وفنادق طارئة', essentials: '🏧 صراف آلي وطعام', photo: '📸 صور جواز وطباعة', translate: '🗣️ ترجمة "فقدت جواز سفري"', share: '📤 مشاركة موقعي' },
      shareCopied: 'تم نسخ رابط موقعك.',
      shareNeedLoc: 'جارٍ تحديد موقعك للمشاركة…',
      translatePhrase: 'I have lost my passport. Please help me find the nearest police station or my embassy.',
      stepsTitle: 'ماذا تفعل عند فقدان أو سرقة جواز سفرك',
      steps: [
        'إذا كنت في خطر، اتصل برقم الطوارئ المحلي أولاً.',
        'أبلغ الشرطة المحلية واطلب محضراً مكتوباً أو رقم بلاغ، فمعظم السفارات وشركات التأمين تطلبه.',
        'تواصل مع سفارتك أو قنصليتك وأبلغ عن فقدان الجواز واطلب <b>جواز سفر طارئ أو وثيقة سفر</b> وحدد موعد سفرك.',
        'اسأل عن المستندات المطلوبة والرسوم وهل تحتاج إلى موعد. عادةً: صور شخصية، أي هوية أو نسخة من الجواز، بلاغ الشرطة وحجز السفر.',
        'قبل السفر، تأكد أن شركة الطيران وكل دولة في مسارك تقبل وثيقة السفر الطارئة، وهل تحتاج إلى تأشيرة جديدة أو تصريح خروج.'
      ],
      types: { embassy: 'سفارة', 'high commission': 'مفوضية عليا', 'apostolic nunciature': 'سفارة بابوية', 'consulate general': 'قنصلية عامة', consulate: 'قنصلية', 'honorary consulate': 'قنصلية فخرية', 'representative office': 'مكتب تمثيل' },
      of: (t, n) => `${t} ${n}`,
      away: (d) => `يبعد ${d}`,
      listedAs: (n) => `الاسم المسجل: ${n}`,
      hours: (h) => `ساعات العمل المسجلة: ${h}`,
      emergency: (p) => `🆘 طوارئ ${p}`,
      officialWeb: 'الموقع الرسمي',
      contactPage: '📇 صفحة الاتصال الرسمية',
      map: '🗺️ الخريطة',
      searchOfficial: '🔎 ابحث عن بيانات الاتصال الرسمية',
      noPhone: 'رقم الهاتف غير منشور في البيانات المفتوحة. راجع الموقع الرسمي.',
      noEmail: 'البريد الإلكتروني غير منشور في البيانات المفتوحة.',
      notConfirmed: 'لم يتم تأكيده في الفحص الأخير. ربما انتقل أو أُغلق.',
      honorary: 'القنصليات الفخرية غالباً لا تصدر جوازات سفر. اتصل أولاً.',
      officialFinder: (n) => `دليل سفارات ${n} الرسمي`,
      searchMinistry: '🔎 ابحث في وزارة خارجية بلدك',
      chooseBoth: 'اختر جنسيتك والبلد الذي تتواجد فيه.',
      ownCountry: (h) => `أنت في ${h}، حيث يمكن لمكتب الجوازات المحلي مساعدتك. السفارات للمسافرين في الخارج فقط.`,
      finding: 'جارٍ البحث عن سفارتك…',
      locating: 'جارٍ تحديد موقعك…',
      noCountry: 'تعذر تحديد البلد تلقائياً. اختره من القائمة.',
      locatedIn: (h) => `أنت في ${h}. اختر جنسيتك الآن.`,
      offlineSaved: 'أنت غير متصل بالإنترنت. هذه القائمة المحفوظة على هاتفك.',
      savedOn: (d) => `محفوظة بتاريخ ${d}.`,
      loadFail: 'تعذر تحميل قائمة السفارات. تحقق من الاتصال وحاول مجدداً.',
      countryFail: 'تعذر تحميل قائمة الدول. أعد تحميل آيفا وحاول مجدداً.',
      count: (n, nat, host) => `${n} ${n === 1 ? 'مكتب' : 'مكاتب'} لـ ${nat} في ${host}.`,
      checking: 'جارٍ التحقق من أحدث أرقام الهاتف…',
      savedState: 'القائمة المحفوظة.',
      checkedAt: (t) => `آخر فحص: ${t}.`,
      savedUnavailable: (d) => `القائمة المحفوظة${d ? ' بتاريخ ' + d : ''}؛ الفحص المباشر غير متاح حالياً.`,
      noOfficeCovers: (nat, host) => `لا يوجد مكتب مسجل لـ ${nat} في ${host}. هذه السفارات مسؤولة عن هذا البلد.`,
      noOfficeNear: (nat, host, hasNear) => `لا يوجد مكتب مسجل لـ ${nat} في ${host}.` + (hasNear ? ' هذه أقرب المكاتب في دول مجاورة. تواصل معهم لمعرفة الجهة المختصة.' : ' تواصل مع وزارة خارجية بلدك.'),
      sourceTail: 'المصادر: مواقع السفارات الرسمية وويكي بيانات و © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">مساهمو OpenStreetMap</a> (ODbL). تأكد من البيانات مع السفارة قبل التوجه إليها.'
    },
    ckb: {
      dir: 'rtl',
      title: '🛂 ونبوونی پاسپۆرت: پەیوەندی بە باڵیۆزخانەکەتەوە بکە',
      desc: 'ڕەگەزنامەکەت و ئەو وڵاتە هەڵبژێرە کە ئێستا تێیدایت. ئایڤا باڵیۆزخانە و کونسوڵخانەکانی وڵاتەکەت پیشان دەدات لەگەڵ ژمارەی تەلەفۆن و ئیمەیڵ و ماڵپەڕی فەرمی و ڕێنمایی ڕێگا کاتێک بڵاوکرابنەوە.',
      natLbl: 'پاسپۆرتەکەت (ڕەگەزنامە)', hostLbl: 'ئەو وڵاتەی ئێستا تێیدایت',
      natOpt: 'ڕەگەزنامەکەت هەڵبژێرە', hostOpt: 'وڵاتێک هەڵبژێرە',
      findBtn: 'باڵیۆزخانەکەم بدۆزەرەوە', locateBtn: '📍 شوێنەکەم بەکاربهێنە',
      quickTitle: 'یارمەتی خێرا کاتێک پاسپۆرتەکەت ون دەبێت',
      quick: { police: '👮 بنکەکانی پۆلیسی نزیک', numbers: '🆘 ژمارەکانی فریاکەوتنی ناوخۆیی', pharmacy: '💊 دەرمانخانە نزیکەکان', health: '🏥 نەخۆشخانە و فریاکەوتن', stay: '🛏️ هۆتێل و مانەوەی فریاکەوتن', essentials: '🏧 پارە، ATM و خواردن', photo: '📸 وێنەی پاسپۆرت و چاپ', translate: '🗣️ وەرگێڕانی "پاسپۆرتەکەم ون بووە"', share: '📤 هاوبەشکردنی شوێنەکەم' },
      shareCopied: 'بەستەری شوێنەکەت کۆپی کرا.',
      shareNeedLoc: 'دۆزینەوەی شوێنەکەت بۆ هاوبەشکردن…',
      translatePhrase: 'I have lost my passport. Please help me find the nearest police station or my embassy.',
      stepsTitle: 'چی بکەیت کاتێک پاسپۆرتەکەت ون دەبێت یان دەدزرێت',
      steps: [
        'ئەگەر لە مەترسیدایت، سەرەتا پەیوەندی بە ژمارەی فریاکەوتنی ناوخۆییەوە بکە.',
        'پۆلیسی ناوخۆیی ئاگادار بکەرەوە و داوای ڕاپۆرتی نووسراو یان ژمارەی سکاڵا بکە. زۆربەی باڵیۆزخانە و بیمەکان داوای دەکەن.',
        'پەیوەندی بە باڵیۆزخانە یان کونسوڵخانەکەتەوە بکە، ونبوونی پاسپۆرتەکە ڕابگەیەنە و داوای <b>پاسپۆرتی فریاکەوتن یان بەڵگەنامەی گەشت</b> بکە و کاتی گەشتەکەت بڵێ.',
        'بپرسە چی لەگەڵ خۆت ببەیت، تێچووەکەی چەندە و ئایا پێویستت بە کاتگرتن هەیە. بە گشتی: وێنەی پاسپۆرت، هەر ناسنامەیەک یان کۆپیی پاسپۆرت، ڕاپۆرتی پۆلیس و بلیتی گەشت.',
        'پێش فڕین دڵنیابە هێڵی ئاسمانی و هەموو وڵاتانی سەر ڕێگاکەت بەڵگەنامە فریاکەوتنەکە قبووڵ دەکەن و ئایا پێویستت بە ڤیزای نوێ یان مۆڵەتی دەرچوون هەیە.'
      ],
      types: { embassy: 'باڵیۆزخانە', 'high commission': 'کۆمیسیۆنی باڵا', 'apostolic nunciature': 'باڵیۆزخانەی ڤاتیکان', 'consulate general': 'کونسوڵخانەی گشتی', consulate: 'کونسوڵخانە', 'honorary consulate': 'کونسوڵخانەی فەخری', 'representative office': 'نووسینگەی نوێنەرایەتی' },
      of: (t, n) => `${t}ی ${n}`,
      away: (d) => `${d} دوورە`,
      listedAs: (n) => `ناوی تۆمارکراو: ${n}`,
      hours: (h) => `کاتی دەوام: ${h}`,
      emergency: (p) => `🆘 فریاکەوتن ${p}`,
      officialWeb: 'ماڵپەڕی فەرمی',
      contactPage: '📇 پەڕەی پەیوەندی فەرمی',
      map: '🗺️ نەخشە',
      searchOfficial: '🔎 گەڕان بۆ پەیوەندی فەرمی',
      noPhone: 'ژمارەی تەلەفۆن لە داتا کراوەکاندا بڵاونەکراوەتەوە. سەیری ماڵپەڕی فەرمی بکە.',
      noEmail: 'ئیمەیڵ لە داتا کراوەکاندا بڵاونەکراوەتەوە.',
      notConfirmed: 'لە دوایین پشکنیندا پشتڕاست نەکرایەوە. ڕەنگە شوێنەکەی گۆڕابێت یان داخرابێت.',
      honorary: 'کونسوڵخانە فەخرییەکان زۆرجار ناتوانن پاسپۆرت دەربکەن. سەرەتا تەلەفۆن بکە.',
      officialFinder: (n) => `ڕێبەری فەرمی باڵیۆزخانەکانی ${n}`,
      searchMinistry: '🔎 گەڕان لە وەزارەتی دەرەوەی وڵاتەکەت',
      chooseBoth: 'ڕەگەزنامەکەت و ئەو وڵاتە هەڵبژێرە کە تێیدایت.',
      ownCountry: (h) => `تۆ لە ${h}یت، لەوێ فەرمانگەی پاسپۆرتی خۆت دەتوانێت یارمەتیت بدات. باڵیۆزخانەکان تەنها بۆ گەشتیارانی دەرەوەن.`,
      finding: 'گەڕان بۆ باڵیۆزخانەکەت…',
      locating: 'دۆزینەوەی شوێنەکەت…',
      noCountry: 'وڵاتەکەت بە خۆکار نەناسرایەوە. لە لیستەکەوە هەڵیبژێرە.',
      locatedIn: (h) => `تۆ لە ${h}یت. ئێستا ڕەگەزنامەکەت هەڵبژێرە.`,
      offlineSaved: 'تۆ ئۆفلاینیت. ئەمە لیستە پاشەکەوتکراوەکەی ناو مۆبایلەکەتە.',
      savedOn: (d) => `پاشەکەوتکراوە لە ${d}.`,
      loadFail: 'لیستی باڵیۆزخانەکان بارنەبوو. پەیوەندی ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵبدەرەوە.',
      countryFail: 'لیستی وڵاتان بارنەبوو. ئایڤا دووبارە باربکەرەوە و هەوڵبدەرەوە.',
      count: (n, nat, host) => `${n} نووسینگەی ${nat} لە ${host}.`,
      checking: 'پشکنینی نوێترین ژمارە تەلەفۆنەکان…',
      savedState: 'لیستی پاشەکەوتکراو.',
      checkedAt: (t) => `دوایین پشکنین: ${t}.`,
      savedUnavailable: (d) => `لیستی پاشەکەوتکراو${d ? ' لە ' + d : ''}؛ پشکنینی ڕاستەوخۆ ئێستا بەردەست نییە.`,
      noOfficeCovers: (nat, host) => `هیچ نووسینگەیەکی ${nat} لە ${host} تۆمار نەکراوە. ئەم باڵیۆزخانانە بەرپرسیارن لەم وڵاتە.`,
      noOfficeNear: (nat, host, hasNear) => `هیچ نووسینگەیەکی ${nat} لە ${host} تۆمار نەکراوە.` + (hasNear ? ' ئەمانە نزیکترین نووسینگەکانن لە وڵاتانی تردا. لێیان بپرسە کێ دەتوانێت یارمەتیت بدات.' : ' پەیوەندی بە وەزارەتی دەرەوەی وڵاتەکەتەوە بکە.'),
      sourceTail: 'سەرچاوەکان: ماڵپەڕە فەرمییەکانی باڵیۆزخانەکان، ویکیداتا و © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">بەشداربووانی OpenStreetMap</a> (ODbL). پێش چوون بۆ باڵیۆزخانە زانیارییەکان لەگەڵیان پشتڕاست بکەرەوە.'
    }
  };
  /* Lost wallet: real ways to get cash. Aiva never holds, lends or sends the money (that needs a payment licence). */
  const WALLET = {
    en: {
      title: '💳 Lost wallet: get emergency cash', tile: 'Lost wallet: get cash →',
      desc: 'No cards, no cash? These are the usual ways to get money quickly, even without your passport.',
      steps: [
        '<b>Call your bank.</b> Freeze your cards and ask for emergency cash. Some banks can give you a code to take money from a cash machine without a card.',
        '<b>Ask family or a friend to send cash</b> through a licensed money transfer company, for you to collect at a branch near you.',
        '<b>Check the ID first.</b> Branches normally ask for photo ID. If your passport is lost, ask the branch what else it accepts before anyone pays.',
        '<b>Call your travel insurer.</b> Many have a 24-hour line and some policies cover emergency cash.',
        '<b>Contact your embassy.</b> Most do not give money, but they can tell you what help is available and issue an emergency travel document.'
      ],
      family: '✉️ Ask family for help', cash: '🏧 Cash machines near me', embassy: '🛂 Find my embassy', wu: 'Western Union', mg: 'MoneyGram',
      copied: 'Message copied. Paste it to someone you trust.',
      msg: 'I have lost my wallet and I need help getting some cash. Please call me first so you know it is really me. You could send money for cash collection with a licensed money transfer company. Before you pay, we need to check which ID the branch will accept from me.',
      safe: 'Never share your PIN, password or bank codes, and never pay a fee to receive money.',
      note: 'Aiva does not hold, lend or send money. Western Union and MoneyGram are separate companies with their own fees and rules.'
    },
    ar: {
      title: '💳 فقدان المحفظة: احصل على نقود طارئة', tile: 'فقدت محفظتك؟ احصل على نقود ←',
      desc: 'بلا بطاقات أو نقود؟ هذه هي الطرق المعتادة للحصول على المال بسرعة، حتى بدون جواز سفرك.',
      steps: [
        '<b>اتصل بالبنك.</b> أوقف بطاقاتك واطلب نقوداً طارئة. بعض البنوك تعطيك رمزاً لسحب المال من الصراف الآلي بدون بطاقة.',
        '<b>اطلب من العائلة أو صديق إرسال نقود</b> عبر شركة تحويل أموال مرخصة لتستلمها من فرع قريب منك.',
        '<b>تحقق من الهوية أولاً.</b> تطلب الفروع عادةً هوية بصورة. إذا فقدت جوازك، اسأل الفرع عما يقبله قبل أن يدفع أحد.',
        '<b>اتصل بشركة تأمين السفر.</b> لدى كثير منها خط يعمل 24 ساعة، وبعض الوثائق تغطي النقود الطارئة.',
        '<b>تواصل مع سفارتك.</b> معظم السفارات لا تعطي مالاً، لكنها توضح لك المساعدة المتاحة وتصدر وثيقة سفر طارئة.'
      ],
      family: '✉️ اطلب المساعدة من العائلة', cash: '🏧 صراف آلي قريب مني', embassy: '🛂 ابحث عن سفارتي', wu: 'Western Union', mg: 'MoneyGram',
      copied: 'تم نسخ الرسالة. أرسلها إلى شخص تثق به.',
      msg: 'فقدت محفظتي وأحتاج إلى مساعدة للحصول على بعض النقود. اتصل بي أولاً لتتأكد أنني أنا. يمكنك إرسال المال لأستلمه نقداً عبر شركة تحويل أموال مرخصة. قبل الدفع، علينا التأكد من الهوية التي يقبلها الفرع مني.',
      safe: 'لا تشارك أبداً الرقم السري أو كلمة المرور أو رموز البنك، ولا تدفع رسوماً لاستلام المال.',
      note: 'آيفا لا تحتفظ بالمال ولا تقرضه ولا ترسله. Western Union و MoneyGram شركتان مستقلتان لهما رسومهما وشروطهما.'
    },
    ckb: {
      title: '💳 ونبوونی جزدان: پارەی فریاکەوتن بەدەست بهێنە', tile: 'جزدانت ون بووە؟ پارە بەدەست بهێنە ←',
      desc: 'نە کارت و نە پارەت هەیە؟ ئەمانە ڕێگا ئاساییەکانن بۆ بەدەستهێنانی پارە بە خێرایی، تەنانەت بەبێ پاسپۆرتیش.',
      steps: [
        '<b>پەیوەندی بە بانکەکەتەوە بکە.</b> کارتەکانت ڕابگرە و داوای پارەی فریاکەوتن بکە. هەندێک بانک کۆدێکت دەدەنێ بۆ ڕاکێشانی پارە لە ATM بەبێ کارت.',
        '<b>داوا لە خێزان یان هاوڕێیەک بکە پارەت بۆ بنێرێت</b> لە ڕێگەی کۆمپانیایەکی مۆڵەتپێدراوی گواستنەوەی پارە، بۆ ئەوەی لە لقێکی نزیکت وەریبگریت.',
        '<b>سەرەتا لە ناسنامە دڵنیابە.</b> لقەکان بە گشتی داوای ناسنامەی وێنەدار دەکەن. ئەگەر پاسپۆرتەکەت ون بووە، پێش ئەوەی کەس پارە بدات لە لقەکە بپرسە چی تر قبووڵ دەکات.',
        '<b>پەیوەندی بە بیمەی گەشتەکەتەوە بکە.</b> زۆریان هێڵی 24 کاتژمێرییان هەیە و هەندێک بیمە پارەی فریاکەوتن دەگرێتەوە.',
        '<b>پەیوەندی بە باڵیۆزخانەکەتەوە بکە.</b> زۆربەیان پارە نادەن، بەڵام پێت دەڵێن چ یارمەتییەک هەیە و بەڵگەنامەی گەشتی فریاکەوتن دەردەکەن.'
      ],
      family: '✉️ داوای یارمەتی لە خێزان بکە', cash: '🏧 ATM ـی نزیک', embassy: '🛂 باڵیۆزخانەکەم بدۆزەرەوە', wu: 'Western Union', mg: 'MoneyGram',
      copied: 'نامەکە کۆپی کرا. بۆ کەسێکی متمانەپێکراوی بنێرە.',
      msg: 'جزدانەکەم ون کردووە و پێویستم بە یارمەتییە بۆ بەدەستهێنانی هەندێک پارە. تکایە سەرەتا پەیوەندیم پێوە بکە بۆ ئەوەی دڵنیابیت کە خۆمم. دەتوانیت لە ڕێگەی کۆمپانیایەکی مۆڵەتپێدراوی گواستنەوەی پارە پارەم بۆ بنێریت. پێش پارەدان، دەبێت بزانین لقەکە چ ناسنامەیەکم لێ قبووڵ دەکات.',
      safe: 'هەرگیز ژمارەی نهێنی، وشەی نهێنی یان کۆدی بانک بە کەس مەدە، و هەرگیز کرێ مەدە بۆ وەرگرتنی پارە.',
      note: 'ئایڤا پارە هەڵناگرێت، قەرز نادات و نانێرێت. Western Union و MoneyGram کۆمپانیای جیاوازن و کرێ و مەرجی خۆیان هەیە.'
    }
  };
  let lang = 'en';
  try { const saved = localStorage.getItem('aiva-emb-lang'); if (I18N[saved]) lang = saved; } catch {}
  const tr = () => I18N[lang] || I18N.en;
  const CKB_COUNTRIES = { IQ: 'عێراق', GB: 'شانشینی یەکگرتوو', US: 'ویلایەتە یەکگرتووەکان', TR: 'تورکیا', DE: 'ئەڵمانیا', FR: 'فەڕەنسا', IN: 'هیندستان', CN: 'چین', AE: 'ئیمارات', JO: 'ئوردن', IR: 'ئێران', SY: 'سووریا', SA: 'سعوودیە', EG: 'میسر', ES: 'ئیسپانیا', IT: 'ئیتاڵیا', NL: 'هۆڵەندا', SE: 'سوید', CA: 'کەنەدا', AU: 'ئوسترالیا', JP: 'ژاپۆن', QA: 'قەتەر', KW: 'کوەیت', LB: 'لوبنان', BE: 'بەلجیکا', AT: 'نەمسا', CH: 'سویسرا', GR: 'یۆنان', RU: 'ڕووسیا', PK: 'پاکستان', AF: 'ئەفغانستان' };
  const dnCache = {};
  const regionName = (c) => {
    const fallback = EM_DB?.countries?.[c]?.name || c;
    if (lang === 'en') return fallback;
    if (lang === 'ckb' && CKB_COUNTRIES[c]) return CKB_COUNTRIES[c];
    try {
      dnCache[lang] ||= new Intl.DisplayNames([lang], { type: 'region' });
      const localized = dnCache[lang].of(c);
      return localized && localized !== c && localized !== fallback ? localized : fallback;
    } catch { return fallback; }
  };

  const ORDER = ['embassy', 'high commission', 'apostolic nunciature', 'consulate general', 'consulate', 'honorary consulate', 'representative office'];
  const group = (t) => (/consul/.test(t) ? 'c' : 'e');
  const nameOf = (c) => regionName(c), dist = (a, b) => emGc(a, b);
  const has = (m) => Number.isFinite(m.lat) && Number.isFinite(m.lon);
  /* "+44 (0)20" is dialled +44 20; Italy keeps its zero. */
  const split = (v) => String(v || '').replace(/(\+\d{1,3})\s*\(0\)\s*/g, (m, c) => (c === '+39' ? '+39 0' : c + ' ')).split(/[;\/]|,(?=\s*[+(0])/).map((s) => s.trim()).filter((s) => s.replace(/\D/g, '').length >= 5);
  const uniq = (list, key) => { const seen = new Set(); return list.filter((x) => { const k = key(x); return k && !seen.has(k) && seen.add(k); }); };
  const get = async (u, ms) => { const r = await fetch(u, { signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  /* Phones: bring the answer into view, only when the traveller asked for it here. */
  const reveal = () => el('embStatus').scrollIntoView({ behavior: 'smooth', block: 'start' });
  let wantReveal = false;
  let seq = 0, here = null, listDateISO = '', lastRender = null;
  const formatDate = (iso, withTime = false) => {
    if (!iso) return '';
    try {
      const loc = lang === 'ckb' ? 'ckb' : lang === 'ar' ? 'ar' : [];
      return withTime ? new Date(iso).toLocaleString(loc, { dateStyle: 'medium', timeStyle: 'short' }) : new Date(iso).toLocaleDateString(loc, { dateStyle: 'medium' });
    } catch { return new Date(iso).toLocaleDateString(); }
  };
  fetch('/embassies/index.json').then((r) => r.json()).then((d) => { if (d.osmDate) listDateISO = d.osmDate; }).catch(() => {});

  function countryOptions(selected, placeholder) {
    if (!EM_DB?.countries) return `<option value="">${esc(placeholder)}</option>`;
    const entries = Object.keys(EM_DB.countries).map((c) => [c, regionName(c)]).sort((a, b) => a[1].localeCompare(b[1], lang));
    return `<option value="">${esc(placeholder)}</option>` + entries.map(([c, n]) => `<option value="${esc(c)}"${c === selected ? ' selected' : ''}>${esc(n)}</option>`).join('');
  }

  function applyLang(next) {
    if (next && I18N[next]) { lang = next; try { localStorage.setItem('aiva-emb-lang', lang); } catch {} }
    const t = tr(), cardEl = el('embassyCard');
    if (!cardEl) return;
    cardEl.setAttribute('dir', t.dir);
    cardEl.setAttribute('lang', lang);
    el('embLangBar')?.querySelectorAll('[data-emb-lang]').forEach((b) => {
      const on = b.dataset.embLang === lang;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (el('embTitle')) el('embTitle').textContent = t.title;
    if (el('embDesc')) el('embDesc').textContent = t.desc;
    if (el('embNatLbl')) el('embNatLbl').textContent = t.natLbl;
    if (el('embHostLbl')) el('embHostLbl').textContent = t.hostLbl;
    if (el('embFind')) el('embFind').textContent = t.findBtn;
    if (el('embLocate')) el('embLocate').textContent = t.locateBtn;
    if (el('embQuickTitle')) el('embQuickTitle').textContent = t.quickTitle;
    el('embQuickActions')?.querySelectorAll('[data-emb-act]').forEach((b) => { if (t.quick?.[b.dataset.embAct]) b.textContent = t.quick[b.dataset.embAct]; });
    if (el('embStepsTitle')) el('embStepsTitle').textContent = t.stepsTitle;
    if (el('embStepsList')) el('embStepsList').innerHTML = t.steps.map((s) => `<li>${s}</li>`).join('');
    renderWallet();
    if (EM_DB?.countries) {
      const curNat = el('embNat')?.value || '', curHost = el('embHost')?.value || '';
      el('embNat').innerHTML = countryOptions(curNat, t.natOpt);
      el('embHost').innerHTML = countryOptions(curHost, t.hostOpt);
      for (const c of ['AQ', 'IO']) el('embNat').querySelector(`option[value="${c}"]`)?.remove();
    }
    if (lastRender) render(lastRender.list, lastRender.nat, lastRender.host, lastRender.noteFn(), lastRender.stateFn(), lastRender.noteFn, lastRender.stateFn);
  }

  function renderWallet() {
    const w = WALLET[lang] || WALLET.en, box = el('walletCard'); if (!box) return;
    box.setAttribute('dir', tr().dir); box.setAttribute('lang', lang);
    el('walTitle').textContent = w.title; el('walDesc').textContent = w.desc; el('walSafe').textContent = w.safe; el('walNote').textContent = w.note; el('walStatus').textContent = '';
    el('walSteps').innerHTML = w.steps.map((s) => `<li>${s}</li>`).join('');
    const b = (act, label, cls = 'light') => `<button class="btn ${cls}" type="button" data-wal-act="${act}">${esc(label)}</button>`;
    el('walActions').innerHTML = b('family', w.family, 'gold') + b('cash', w.cash) + b('embassy', w.embassy) + emLink('https://www.westernunion.com/', esc(w.wu)) + emLink('https://www.moneygram.com/', esc(w.mg));
    if (el('walTile')) el('walTile').textContent = w.tile;
  }
  async function runWallet(act) {
    if (act === 'cash') return openNearby('essentials');
    if (act === 'embassy') return el('embassyCard').scrollIntoView({ behavior: 'smooth' });
    if (act !== 'family') return;
    const w = WALLET[lang] || WALLET.en;
    try {
      if (navigator.share) { await navigator.share({ text: w.msg }); return; }
      await navigator.clipboard.writeText(w.msg); el('walStatus').textContent = w.copied;
    } catch (e) { if (e?.name !== 'AbortError') el('walStatus').textContent = w.msg; }
  }

  const fromRow = ([type, city, lat, lon, phone, email, web, q, osm, name, address, emergency, hours, contact], host) => ({ type, city, lat: lat ?? NaN, lon: lon ?? NaN, phones: split(phone), emergency: split(emergency), emails: email ? [email] : [], web, q, osm: osm ? [osm] : [], name, host, address: address || '', hours: hours || '', contact: contact || '' });
  function absorb(m, x) {
    m.phones = uniq([...(x.phones || []), ...m.phones], (p) => p.replace(/\D/g, '').slice(-8)); m.emergency = uniq([...(x.emergency || []), ...m.emergency], (p) => p.replace(/\D/g, '').slice(-8));
    m.emails = uniq([...(x.emails || []), ...m.emails], (e) => e.toLowerCase()); m.web = m.web || x.web || ''; m.osm = [...new Set([...m.osm, ...(x.osm || [])])];
    for (const k of ['name', 'city', 'address', 'hours', 'q', 'contact']) if (!m[k] && x[k]) m[k] = x[k];
    if (!has(m) && has(x)) { m.lat = x.lat; m.lon = x.lon; } return m;
  }
  /* The same office saved twice, once without a place on the map: same kind, same country, same phone number. */
  const twin = (o, m) => group(o.type) === group(m.type) && o.host === m.host && (!has(o) || !has(m)) && o.phones.some((p) => m.phones.some((q) => p.replace(/\D/g, '').slice(-8) === q.replace(/\D/g, '').slice(-8)));
  /* One office mapped twice (building and entrance) becomes one entry. */
  function fold(list) { const out = []; for (const m of list) { const same = out.find((o) => group(o.type) === group(m.type) && has(o) && has(m) && dist(o, m) < 150) || out.find((o) => twin(o, m)); if (same) { same.old = same.old && m.old; absorb(same, m); } else out.push(m); } return out; }
  function merge(saved, d, host) {
    let list = saved.map((m) => ({ ...m }));
    for (const w of d.wikidata || []) { const m = list.find((x) => x.q === w.q); if (!m) continue; if (w.closed) { list = list.filter((x) => x !== m); continue; } if (w.web) m.web = w.web; absorb(m, { phones: split(w.phone), emails: w.email ? [w.email] : [] }); }
    const live = new Set((d.osm || []).map((o) => o.osm));
    if (d.live?.osm && live.size) list.forEach((m) => { m.old = !m.q && m.osm.length > 0 && !m.osm.some((i) => live.has(i)); });
    for (const o of d.osm || []) {
      const x = { ...o, osm: [o.osm], phones: split(o.phone), emergency: split(o.emergency), emails: o.email ? [o.email] : [], q: '', host };
      const m = list.find((y) => y.osm.includes(o.osm)) || list.find((y) => group(y.type) === group(o.type) && has(y) && dist(y, o) < 400);
      if (m) { if (o.name) m.name = o.name; absorb(m, x); } else list.push(x);
    }
    return list;
  }
  const sort = (list, from) => list.sort((a, b) => !!a.old - !!b.old || (from ? (has(a) ? dist(from, a) : 1e9) - (has(b) ? dist(from, b) : 1e9) : 0) || (group(a.type) < group(b.type)) - (group(a.type) > group(b.type)) || !!(b.phones.length + b.emails.length) - !!(a.phones.length + a.emails.length) || ORDER.indexOf(a.type) - ORDER.indexOf(b.type));

  function mail(m, nat) {
    const enName = EM_DB?.countries?.[nat]?.name || nat;
    const body = `Hello,\n\nI have lost my ${enName} passport and I need an emergency passport or travel document.\n\nFull name:\nDate of birth:\nWhere I am now:\nPhone number:\nDate I need to travel:\nPolice report number (if any):\n\nPlease tell me what to bring, the fee and the earliest appointment.\n\nThank you.`;
    return `mailto:${encodeURIComponent(m.emails[0]).replace('%40', '@')}?subject=${encodeURIComponent('Lost passport: emergency travel document needed')}&body=${encodeURIComponent(body)}`;
  }
  function card(m, nat, from) {
    const t = tr();
    const title = t.of(t.types[m.type] || m.type, nameOf(nat)), place = [m.city, nameOf(m.host)].filter(Boolean).join(', ');
    const enTitle = `${I18N.en.types[m.type] || m.type} of ${EM_DB?.countries?.[nat]?.name || nat}`;
    const enPlace = [m.city, EM_DB?.countries?.[m.host]?.name || m.host].filter(Boolean).join(', ');
    const find = `https://www.google.com/search?q=${encodeURIComponent(`${enTitle} ${enPlace} official website phone email lost passport`)}`;
    const same = (a, b) => a.replace(/\D/g, '').slice(-8) === b.replace(/\D/g, '').slice(-8), emergency = m.emergency.filter((p) => !m.phones.some((q) => same(p, q)));
    const links = [...emergency.map((p) => `<a class="btn call" dir="ltr" href="${esc(emTel(p))}">${esc(t.emergency(p))}</a>`), ...m.phones.slice(0, 3).map((p) => `<a class="btn" dir="ltr" href="${esc(emTel(p))}">📞 ${esc(p)}</a>`)];
    if (m.emails[0]) links.push(`<a class="btn light" dir="ltr" href="${esc(mail(m, nat))}">✉️ ${esc(m.emails[0])}</a>`);
    if (/^https?:\/\//.test(m.web || '')) links.push(emLink(m.web, esc(t.officialWeb)));
    if (/^https?:\/\//.test(m.contact || '') && (!m.phones.length && !m.emergency.length || !m.emails.length)) links.push(emLink(m.contact, esc(t.contactPage)));
    if (has(m)) links.push(aivaDirectionsButton({ name: title, lat: m.lat, lon: m.lon }, em.place) || emLink(`https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lon}`, esc(t.map)));
    if (!m.phones.length || !m.emails.length || !m.web) links.push(emLink(find, esc(t.searchOfficial)));
    const hasPhone = m.phones.length > 0 || m.emergency.length > 0;
    return `<div class="item"><i class="em-dot grey"></i><div class="em-body"><div class="item-title">${esc(title)}</div><div class="mini">${esc(place)}${from && has(m) ? ' · ' + esc(t.away(emDist(Math.round(dist(from, m))))) : ''}</div>${m.name ? `<div class="mini">${esc(t.listedAs(m.name))}</div>` : ''}${m.address ? `<div class="mini">📍 <span dir="auto">${esc(m.address)}</span></div>` : ''}${m.hours ? `<div class="mini">🕐 ${esc(t.hours(m.hours))}</div>` : ''}${hasPhone ? '' : `<div class="mini"><b>${esc(t.noPhone)}</b></div>`}${m.emails.length ? '' : `<div class="mini">${esc(t.noEmail)}</div>`}${m.old ? `<div class="mini">${esc(t.notConfirmed)}</div>` : ''}${m.type === 'honorary consulate' ? `<div class="mini">${esc(t.honorary)}</div>` : ''}<div class="em-links">${links.join('')}</div></div></div>`;
  }
  function render(list, nat, host, note, state, noteFn, stateFn) {
    const t = tr(), from = here && here.cc === host ? here : null; list = sort(list, from);
    lastRender = { list, nat, host, noteFn: noteFn || (() => note), stateFn: stateFn || (() => state) };
    el('embStatus').textContent = note;
    el('embList').innerHTML = list.slice(0, 40).map((m) => card(m, nat, from || (here && m.host !== host ? here : null))).join('') +
      (nat === 'GB' ? `<div class="em-links" style="margin-top:10px">${emLink('https://www.gov.uk/emergency-travel-document', '🛂 GOV.UK: emergency travel document')}</div>` : '') +
      (FINDER[nat] ? `<div class="em-links" style="margin-top:10px">${emLink(FINDER[nat], esc(t.officialFinder(nameOf(nat))))}</div>` : '') +
      (list.length ? '' : `<div class="em-links">${emLink(`https://www.google.com/search?q=${encodeURIComponent(`${EM_DB?.countries?.[nat]?.name || nat} foreign ministry embassy responsible for ${EM_DB?.countries?.[host]?.name || host} emergency contact`)}`, esc(t.searchMinistry))}</div>`);
    el('embSource').innerHTML = `${esc(state)} ${t.sourceTail}`;
  }
  async function find() {
    const nat0 = el('embNat').value, host = el('embHost').value, me = ++seq, nat = STATE[nat0] || nat0;
    const jump = wantReveal; wantReveal = false; lastRender = null;
    if (!nat0 || !host) { el('embStatus').textContent = tr().chooseBoth; return; }
    try { localStorage.setItem('aiva-emb-nat', nat0); } catch {}
    el('embList').innerHTML = ''; el('embSource').textContent = '';
    if (nat === host || STATE[host] === nat) { el('embStatus').textContent = tr().ownCountry(nameOf(host)); return; }
    el('embStatus').textContent = tr().finding; let shown = false;
    const show = (...a) => { render(...a); if (jump && !shown) { shown = true; reveal(); } };
    const key = `aiva-emb-${nat}-${host}`; let file;
    try { file = await get(`/embassies/${nat}.json`, 20000); } catch {
      let kept = null; try { kept = JSON.parse(localStorage.getItem(key)); } catch {}
      if (me !== seq) return;
      if (kept?.list?.length) {
        const noteFn = () => tr().offlineSaved, stateFn = () => tr().savedOn(formatDate(kept.at));
        return show(kept.list.map((m) => ({ ...m, lat: m.lat ?? NaN, lon: m.lon ?? NaN })), nat, host, noteFn(), stateFn(), noteFn, stateFn);
      }
      el('embStatus').textContent = tr().loadFail; return;
    }
    if (me !== seq) return;
    const rows = (h) => (file.missions[h] || []).map((r) => fromRow(r, h)), own = fold(rows(host));
    if (own.length) {
      const noteFn = () => tr().count(own.length, nameOf(nat), nameOf(host)) + ' ' + tr().checking, stateFn = () => tr().savedState;
      show(own, nat, host, noteFn(), stateFn(), noteFn, stateFn);
    }
    let d = null; try { d = await get(`/api/emergency/embassies?nat=${nat}&in=${host}&q=${own.map((m) => m.q).filter(Boolean).join(',')}`, 45000); } catch {}
    if (me !== seq) return;
    const checked = !!(d && (d.live?.osm || d.live?.wikidata)), list = checked ? fold(merge(own, d, host)) : own;
    const stateFn = () => (checked ? tr().checkedAt(formatDate(d.retrieved, true)) : tr().savedUnavailable(formatDate(listDateISO)));
    if (list.length) {
      if (checked) try { localStorage.setItem(key, JSON.stringify({ at: d.retrieved, list })); } catch {}
      const noteFn = () => tr().count(list.length, nameOf(nat), nameOf(host));
      return show(list, nat, host, noteFn(), stateFn(), noteFn, stateFn);
    }
    /* No office here: the ones recorded as responsible for this country, otherwise the nearest abroad. */
    const cover = (file.covers[host] || []).flatMap(rows).filter((m) => group(m.type) === 'e');
    if (cover.length) {
      const noteFn = () => tr().noOfficeCovers(nameOf(nat), nameOf(host));
      return show(fold(cover), nat, host, noteFn(), stateFn(), noteFn, stateFn);
    }
    let at = here && here.cc === host ? here : null; if (!at) try { at = await get(`/api/emergency/geocode?q=${encodeURIComponent(EM_DB?.countries?.[host]?.name || host)}`, 20000); } catch {}
    if (me !== seq) return;
    const near = at ? fold(Object.keys(file.missions).flatMap(rows).filter((m) => has(m) && m.type !== 'honorary consulate')).sort((a, b) => dist(at, a) - dist(at, b)).slice(0, 5) : [];
    const noteFn = () => tr().noOfficeNear(nameOf(nat), nameOf(host), near.length > 0);
    show(near, nat, host, noteFn(), stateFn(), noteFn, stateFn);
  }
  function openNearby(cat) {
    const chip = document.querySelector(`[data-em-cat="${cat}"]`);
    if (chip) chip.click();
    const box = el('emPlaces');
    if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (!em?.place && typeof emLocate === 'function') emLocate();
  }
  async function runQuick(act) {
    if (['police', 'pharmacy', 'health', 'stay', 'essentials'].includes(act)) return openNearby(act);
    if (act === 'numbers') {
      const host = el('embHost')?.value || here?.cc || '', sel = el('emCountry');
      if (sel && host && sel.querySelector(`option[value="${host}"]`)) { sel.value = host; sel.dispatchEvent(new Event('change')); }
      (el('emCountryNums') || sel)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (act === 'photo') {
      const host = el('embHost')?.value || here?.cc || '';
      const q = here && Number.isFinite(here.lat) ? `passport photo print shop near ${here.lat.toFixed(4)},${here.lon.toFixed(4)}` : `passport photo print shop ${EM_DB?.countries?.[host]?.name || ''}`.trim();
      window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`, '_blank', 'noopener,noreferrer');
      return;
    }
    if (act === 'translate') {
      if (typeof go === 'function') go('translate');
      const box = el('sourceText');
      if (box) { box.value = tr().translatePhrase; box.focus(); }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (act === 'share') {
      const p = here && Number.isFinite(here.lat) ? here : (em?.place && Number.isFinite(em.place.lat) ? em.place : null);
      if (!p) { el('embStatus').textContent = tr().shareNeedLoc; if (typeof emLocate === 'function') emLocate(); return; }
      const url = `${location.origin}/?aivaMap=${p.lat},${p.lon}`;
      try {
        if (navigator.share) { await navigator.share({ title: 'My location (Aiva Emergency)', text: 'My current location:', url }); return; }
        await navigator.clipboard.writeText(url);
        el('embStatus').textContent = tr().shareCopied;
      } catch {}
    }
  }
  async function setup() {
    if (!el('embassyCard')) return;
    el('embFind').onclick = () => { wantReveal = true; find(); }; el('embLocate').onclick = () => { wantReveal = true; el('embStatus').textContent = tr().locating; emLocate(); };
    el('embTile').onclick = (e) => { e.preventDefault(); el('embassyCard').scrollIntoView({ behavior: 'smooth' }); };
    el('embLangBar')?.addEventListener('click', (e) => { const btn = e.target.closest('[data-emb-lang]'); if (btn) applyLang(btn.dataset.embLang); });
    el('embQuickActions')?.addEventListener('click', (e) => { const btn = e.target.closest('[data-emb-act]'); if (btn) runQuick(btn.dataset.embAct); });
    el('walActions')?.addEventListener('click', (e) => { const btn = e.target.closest('[data-wal-act]'); if (btn) runWallet(btn.dataset.walAct); });
    el('walTile')?.addEventListener('click', (e) => { e.preventDefault(); el('walletCard').scrollIntoView({ behavior: 'smooth' }); });
    applyLang(lang);
    await emLoadNumbers(); if (!EM_DB) { el('embStatus').textContent = tr().countryFail; return; }
    let nat = ''; try { nat = localStorage.getItem('aiva-emb-nat') || ''; } catch {}
    el('embNat').innerHTML = countryOptions(nat, tr().natOpt); el('embHost').innerHTML = countryOptions(here?.cc || '', tr().hostOpt);
    for (const c of ['AQ', 'IO']) el('embNat').querySelector(`option[value="${c}"]`)?.remove();
  }
  window.aivaEmbassy = { find, setLang: applyLang, place(p) { here = { lat: p.lat, lon: p.lon, cc: String(p.countryCode || '').toUpperCase() }; if (!here.cc) { if (el('embStatus').textContent === tr().locating) el('embStatus').textContent = tr().noCountry; return; } el('embHost').value = here.cc; if (el('embNat').value) find(); else el('embStatus').textContent = tr().locatedIn(nameOf(here.cc)); } };
  setup();
})();
