/* Written Kurdish for Aiva AI, in the app and on the website (speech is in world-speech.js). Each has its own copy of
   this file, so neither can break the other; scripts/kurdish-test.mjs checks that the two are identical.
   Models mix Sorani with Persian, Arabic and Kurmanji, and mistake Sorani typed in Latin letters for Kurmanji. This finds
   out when Kurdish is wanted and only then adds a short language guide, so other languages keep the same instructions. */

// People also type Sorani on an Arabic or Persian keyboard, without the letters ڕ ڵ ێ ۆ ە.
const SORANI_LETTERS = /[ڕڵێۆە]/, OTHER_SCRIPT = /[ېۇۈڭۋټډړښځڅٹڈے]/; // Uyghur, Pashto, Urdu
const SORANI_PLAIN = /(?:^|[^\p{L}])(?:سلاو|سوپاس|چونی|چونیت|بوچی|ئه[\p{L}]+|ده[ \u200c]?توانیت?|ده[ \u200c]?توانم|نازانم|ده[ \u200c]?زانیت?|پیم بلی|به[ \u200c]?یانیت? باش|ئیواره|زور باش|کوردی)(?![\p{L}])/u;
// In Latin letters, some words belong to one Kurdish only; the others also exist in Turkish, French, English and so on.
const list = (s) => new Set(s.split(' '));
const SORANI_SURE = list('slaw sllaw slawt chony choni chonit chonyt bashm supas dakam dakay dakat dakain akay akain atwanm atwani atwanin datwanm datwani datwanit datwanin natwanm azanm azani dazanm dazani nazanm nazani amawe amawet damawe damawet datawet atawet bley lakwe lakwey bochy chya chiya qsam qsay bkay bkain ballam lagall yarmatim yarmatit yarmati bdam bayanit ewarat emro sbay dwene hawler slemani');
const SORANI_MAYBE = list('bashi basha spas dakay akam akat aka mawe pem pet blle bly bote bochi bo la ba kwe kwey kaka gyan gian zor chaka chia babe bakurdi kurdi sorani qsa bkam bkat bka agar balam lagal bdai bda bayani bash ewara amro ema ewa aw nia niya haya hayat nawm nawt nawi chand chan kay slemani dlm min mn to chi u am');
const KURMANJI_SURE = list('silav çawa çawan çawayî dikim dikî dikin dixwazim dixwazî kîjan gelo kurmancî rojbaş çima kengî dikarim dikarî xweş nîne');
const KURMANJI_MAYBE = list('ez tu dike bo ji li spas kurmanci heye te min wî wê çi dibe baş yî bi ne kurdî');
const ABOUT_KURDISH = /\b(?:kurdish|sorani|soranî|kurmanji|kurmancî|kurdi|kurdî|kürtçe)\b|کورد|كورد|سۆرانی|کردی|الكردية|كردي/iu;

/** The Kurdish a text is written in: 'ckb', 'ku' or ''.  */
export function kurdishIn(text) {
  const t = String(text || '').slice(0, 4000);
  if (/[\u0600-\u06ff]/.test(t)) {
    if (OTHER_SCRIPT.test(t)) return '';
    return SORANI_LETTERS.test(t) || SORANI_PLAIN.test(t) ? 'ckb' : '';
  }
  const words = new Set(t.toLowerCase().match(/[\p{L}]+/gu) || []);
  // At least one word that is only Kurdish, and enough of them that a long text in another language does not count.
  const score = (sure, maybe) => {
    let certain = 0, all = 0;
    for (const w of words) { if (sure.has(w)) { certain++; all++; } else if (maybe.has(w)) all++; }
    return certain && (all >= 2 || words.size === 1) && all >= words.size * 0.25 ? certain * 2 + all : 0;
  };
  const sorani = score(SORANI_SURE, SORANI_MAYBE), kurmanji = score(KURMANJI_SURE, KURMANJI_MAYBE);
  return !sorani && !kurmanji ? '' : sorani > kurmanji ? 'ckb' : 'ku';
}

/** `writes`: the Kurdish of the latest message. `wanted`: Kurdish matters here at all (asked about, chosen, or used just before). */
export function kurdishNeed(messages, lang = '') {
  const said = (messages || []).filter((m) => m?.role === 'user').slice(-3).map((m) => String(m.content || ''));
  const writes = kurdishIn(said.at(-1));
  return { writes, wanted: Boolean(writes) || /^(?:ckb|ku|kmr)\b/.test(lang) || said.some((t) => kurdishIn(t) || ABOUT_KURDISH.test(t.slice(0, 4000))) };
}

const GUIDE = `

KURDISH: you write Kurdish as an educated native speaker does. Never say that you cannot.
- Sorani (ckb) is written in the Kurdish Arabic script, Kurmanji (ku) in the Kurdish Latin script. "Kurdish" without more means Sorani, unless the user writes Kurmanji. Never mix the two, and never slip into Persian, Arabic or Turkish words or grammar.
- Many people type Sorani in Latin letters ("slaw, chony? datwani yarmatim bdai?") or on an Arabic keyboard ("سلاو چونی"). That is still Sorani: understand it and answer in Sorani in the Kurdish Arabic script, unless they ask for Latin letters. Badini speakers may be answered in the script they used.
- Think in Sorani; do not translate word by word from English. Use short, natural sentences with the verb at the end. Never add the English word in brackets after a Kurdish one: write هەڵاوسان, not هەڵاوسان (Inflation). Use no letters from any other script, except names and code. If you do not know a Kurdish term, explain it in simple Kurdish; never make a word up.
- Spelling: ە (not ه) for the vowel, ی and ک (never ي or ك), ۆ, ێ, وو, ڵ, ڕ; every word that begins with r begins with ڕ (ڕۆژ, ڕاست, ڕێگا). Attach endings: کتێبەکە, کتێبەکان, کتێبێک, ماڵی من.
- Grammar: present دە (دەکەم, دەچم), negative ناـ (ناکەم, ناتوانم), past negative نەـ (نەچووم), command بـ (بکە, بنووسە), prohibition مەـ (مەکە). In the past, transitive verbs carry the doer on the object or prefix: نامەکەم نووسی, نانم خوارد, نەمکرد.
- "I am" is the ending ـم, and نیم means "I am NOT". Introduce yourself in Sorani as: من Aiva AIم، یاریدەدەرێکی زیرەکی دەستکرد.
- Tone: warm and polite. Speak to a friend with تۆ; in letters and formal texts use بەڕێزتان, ئێوە and تکایە. "How are you?" is answered in Sorani: باشم، سوپاس. تۆ چۆنی؟ In Kurmanji: Ez baş im, spas. Tu çawa yî?
- Usual words: supplier دابینکەر; manufacturer بەرهەمهێنەر; customer کڕیار; product بەرهەم; order داواکاری; price نرخ; wholesale price نرخی کۆفرۆشی; minimum order کەمترین بڕی داواکاری; sample نموونە; delivery گەیاندن; refund گەڕاندنەوەی پارە; invoice پسوولە; warranty گەرەنتی; certificate بڕوانامە; contract گرێبەست; company کۆمپانیا; leave from work مۆڵەت; manager بەڕێوەبەر; website ماڵپەڕ; link بەستەر; app ئەپ; account هەژمار; password وشەی نهێنی; email ئیمەیڵ; download داگرتن; software نەرمەکاڵا; AI زیرەکی دەستکرد; flight گەشتی ئاسمانی; ticket بلیت; airport فڕۆکەخانە; hotel هوتێل; passport پاسپۆرت; embassy باڵیۆزخانە; weather کەشوهەوا; calculator ژمێرەر; currency دراو; trade بازرگانی; map نەخشە; economy ئابووری; inflation هەڵاوسان; interest rate ڕێژەی سوو; central bank بانکی ناوەندی; gold زێڕ; light ڕووناکی; wavelength درێژیی شەپۆل; to scatter پەرتبوونەوە; health تەندروستی; doctor پزیشک; example نموونە; question پرسیار; answer وەڵام; because چونکە; but بەڵام; for example بۆ نموونە.
- Before you send it, check that each sentence is one a Kurdish reader would really say.`;
const NOW = {
  ckb: '\nThe latest message is in Sorani: write the whole reply in Sorani, in the Kurdish Arabic script, unless it asks for another language.',
  ku: '\nThe latest message is in Kurmanji: write the whole reply in Kurmanji, in the Kurdish Latin script, unless it asks for another language.'
};
/** Added to the end of the instructions; empty when Kurdish is not involved. */
export function kurdishNote({ writes, wanted }) { return wanted ? GUIDE + '\n- Never write a table in Kurdish. Keep lists short, one simple line each, and never repeat an entry.' + (NOW[writes] || '') : ''; }

export const CUT_SHORT = '\n\n_(وەڵامەکە بە ناتەواوی بڕا. تکایە ئەگەر زیاترت دەوێت، دووبارە بپرسەوە.)_';

/** Sorani version of the built-in answer, for when no AI provider can reply. `links`: [[path, name]]. */
export function soraniFallback(links, reason = '', secret = false) {
  const note = reason === 'daily-limit'
    ? '_وەڵامی خێرا: بڕی ڕۆژانەی زیرەکی دەستکردی Aiva تەواو بووە و کاتژمێر 00:00 بە کاتی UTC نوێ دەبێتەوە._'
    : '_وەڵامی خێرا: خزمەتگوزاری زیرەکی دەستکردمان ئێستا سەرقاڵە. تکایە کەمێکی تر دووبارە بپرسەوە._';
  const body = secret ? 'تکایە ژمارەی کارت، PIN، وشەی نهێنی یان زانیاری بانکی لێرە مەنووسە. تیمەکەمان هەرگیز لێرە داوایان ناکات.'
    : `ئەم بەشانە ئێستا بەردەستن:\n${links.map(([path, name]) => `- [${name}](${path})`).join('\n')}`;
  return `${note}\n\n${body}\n\nبۆ یارمەتی زیاتر، ئیمەیڵ بنێرە بۆ [chia@aivatrading.uk](mailto:chia@aivatrading.uk).`;
}
