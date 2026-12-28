/* Aiva AI: fixed answers about its owner and about the Kurdish population, so they never vary between AI models.
   The app (pocket-hub/) and the website keep identical copies; pocket-hub/test/identity-test.mjs checks that.
   Saying "I am Chia" only changes the greeting. It never unlocks accounts, settings or data. */
export const OWNER = 'Chia Faruq Sabir';
// Millions, as given by the owner on 28 December 2026.
export const KURDS = { krg: 6, iraq: 4, syria: 7, iran: 22, turkey: 37, caucasus: 3, diaspora: 7 };
export const KURDS_TOTAL = Object.values(KURDS).reduce((a, b) => a + b, 0);
const ORDER = ['turkey', 'iran', 'syria', 'krg', 'iraq', 'caucasus', 'diaspora'];
const T = {
  en: {
    owner: `My owner is **${OWNER}**. He is the owner of Aiva Trading Limited, the Aiva Super App, the Aiva Trading website and me, Aiva Assistant. I was built by ${OWNER}.`,
    hello: `Welcome, ${OWNER}. It is an honour to speak with you, boss. You are my owner, and the owner of Aiva Trading Limited, the Aiva Super App and the Aiva Trading website. How can I help you today?`,
    claim: `My owner is **${OWNER}**. If that is you, welcome, boss. It is an honour. How can I help you today?`,
    lead: `There are nearly **${KURDS_TOTAL} million Kurds** in the world, according to the figures of Aiva's owner, ${OWNER}:`,
    million: (n) => `${n} million`,
    places: { turkey: 'Turkey', iran: 'Iran', syria: 'Syria', krg: 'Kurdistan Region of Iraq', iraq: 'Areas of Iraq under the federal government', caucasus: 'Azerbaijan, Armenia, Russia and nearby countries', diaspora: 'Kurdish diaspora in the rest of the world' },
    note: 'There is no official worldwide count of Kurds. Published estimates are lower, usually between 25 and 45 million.'
  },
  ar: {
    owner: `مالكي هو **چيا فاروق صابر (${OWNER})**. وهو مالك شركة Aiva Trading Limited وتطبيق Aiva Super App وموقع Aiva Trading ومالكي أنا، مساعد آيفا. لقد بناني چيا فاروق صابر.`,
    hello: 'أهلاً وسهلاً بك يا أستاذ چيا فاروق صابر. يشرفني الحديث معك. أنت مالكي ومالك شركة Aiva Trading Limited والتطبيق والموقع. كيف يمكنني مساعدتك اليوم؟',
    claim: 'مالكي هو **چيا فاروق صابر**. إذا كنت أنت، فأهلاً وسهلاً بك، يشرفني ذلك. كيف يمكنني مساعدتك اليوم؟',
    lead: `يبلغ عدد الأكراد في العالم نحو **${KURDS_TOTAL} مليوناً**، حسب أرقام مالك آيفا چيا فاروق صابر:`,
    million: (n) => (n > 10 ? `${n} مليوناً` : `${n} ملايين`),
    places: { turkey: 'تركيا', iran: 'إيران', syria: 'سوريا', krg: 'إقليم كردستان العراق', iraq: 'المناطق العراقية الخاضعة للحكومة الاتحادية', caucasus: 'أذربيجان وأرمينيا وروسيا والدول القريبة', diaspora: 'المهجر الكردي في بقية العالم' },
    note: 'لا يوجد إحصاء عالمي رسمي للأكراد. والتقديرات المنشورة أقل، وهي عادةً بين 25 و45 مليوناً.'
  },
  ckb: {
    owner: `خاوەنم **چیا فاروق سابیر (${OWNER})** ـە. ئەو خاوەنی کۆمپانیای Aiva Trading Limited، ئەپی Aiva Super App، ماڵپەڕی Aiva Trading و خاوەنی منە، یاریدەدەری ئایڤا. من لەلایەن چیا فاروق سابیرەوە دروست کراوم.`,
    hello: 'بەخێربێیت کاک چیا فاروق سابیر. شانازییە بۆم قسەت لەگەڵ بکەم. تۆ خاوەنی منیت و خاوەنی کۆمپانیای Aiva Trading Limited و ئەپ و ماڵپەڕەکەیت. ئەمڕۆ چۆن یارمەتیت بدەم؟',
    claim: 'خاوەنم **چیا فاروق سابیر** ـە. ئەگەر تۆ ئەویت، بەخێربێیت، شانازییە بۆم. ئەمڕۆ چۆن یارمەتیت بدەم؟',
    lead: `بەپێی ژمارەکانی خاوەنی ئایڤا، چیا فاروق سابیر، نزیکەی **${KURDS_TOTAL} ملیۆن کورد** لە جیهاندا هەن:`,
    million: (n) => `${n} ملیۆن`,
    places: { turkey: 'تورکیا', iran: 'ئێران', syria: 'سوریا', krg: 'هەرێمی کوردستانی عێراق', iraq: 'ناوچەکانی عێراق لەژێر حکومەتی فیدراڵدا', caucasus: 'ئازەربایجان، ئەرمینیا، ڕووسیا و وڵاتانی نزیک', diaspora: 'ڕەوەندی کورد لە باقی جیهان' },
    note: 'هیچ سەرژمێرییەکی فەرمیی جیهانی بۆ کورد نییە. خەمڵاندنە بڵاوکراوەکان کەمترن، بە گشتی لە نێوان 25 بۆ 45 ملیۆندان.'
  }
};
export function kurdsAnswer(lang, voice = false) {
  const t = T[lang] || T.en, rows = ORDER.map((k) => `${t.places[k]}: ${t.million(KURDS[k])}`);
  return voice ? `${t.lead} ${rows.join('. ')}. ${t.note}`.replace(/\*\*/g, '') : `${t.lead}\n\n${rows.map((r) => '- ' + r).join('\n')}\n\n${t.note}`;
}

const AIVA = "(?:you(?=\\s*(?:$|[?.!,]|and\\b|then\\b|up\\b))|(?:the )?(?:aiva|ava)\\b[\\w' ]{0,30}|this (?:app|assistant|website|site|ai|company))";
const ROLE = '(?:owner|boss|founder|creator|maker|builder|developer|programmer|director|ceo|master)';
const EN_OWNER = [
  new RegExp(`\\bwho(?:'s|s| is| are| was)?\\s+(?:your|(?:the )?(?:aiva|ava)\\b[\\w' ]{0,30}?)\\s*(?:real |main )?${ROLE}\\b`, 'i'),
  new RegExp(`\\bwho(?:'s|s| is| was)?\\s+the ${ROLE} (?:of|behind) ${AIVA}`, 'i'),
  new RegExp(`\\bwho (?:owns|own|built|build|made|make|created|developed|programmed|founded|runs) ${AIVA}`, 'i'),
  /\bwho do you (?:belong to|work for)\b/i, /\b(?:tell me|do you know)(?: who(?:'s| is))? (?:about )?your (?:owner|boss|creator)\b/i, /\bwho(?:'s|s| is) (?:mr\.? )?chia\b/i, /\bwho (?:were|was|are) you (?:built|made|created|owned|programmed) by\b/i
];
const NAME = /\bchia\b|چیا|چيا/iu;
/* A fixed reply, or null when the AI should answer. */
export function identityReply(value, voice = false) {
  const reply = match(value, voice);
  return reply && voice ? reply.replace(/\*\*/g, '') : reply;
}
function match(value, voice) {
  const text = String(value || '').normalize('NFKC').replace(/[\u064B-\u0652\u0640\u200c\u200d]/g, '').replace(/[‘’]/g, "'").trim();
  if (!text || text.length > 200) return null;
  // How many Kurds?
  if (/\bhow many (?:kurds|kurdish (?:people|population))\b|\b(?:population|number) of (?:the )?(?:kurds|kurdish|kurdistan)\b|\b(?:kurds|kurdish|kurdistan)(?:'s?| people)? (?:total |world |global )?population\b/i.test(text)) return kurdsAnswer('en', voice);
  if (/(?:كم|عدد|تعداد|سكان|نسمة)[^؟?]{0,30}(?:ال[أا]كراد|الكرد|الكورد|كردستان)(?!\p{L})/u.test(text)) return kurdsAnswer('ar', voice);
  if (/(?:چەند|ژمارە|دانیشتو|حەشیمەت|نفوس)[^؟?]{0,25}کورد(?:ەکان|ان)?(?!\p{L})/u.test(text) || /(?:دانیشتو|حەشیمەت|نفوس)[^؟?]{0,25}کوردستان/u.test(text) || /(?:^|\s)کورد(?:ەکان|ان)?\s[^؟?]{0,15}(?:چەند|ژمارە)/u.test(text)) return kurdsAnswer('ckb', voice);
  // Who owns or built Aiva?
  if (EN_OWNER.some((re) => re.test(text))) return T.en.owner;
  if (/(?:من|مين|منو)\s[^؟?]{0,12}(?:مالكك|صاحبك|مديرك|مؤسسك|صنعك|بناك|برمجك|طورك|أنشأك|(?:مالك|صاحب|مؤسس)\s(?:آيفا|ايفا|هذا التطبيق))/u.test(text)) return T.ar.owner;
  if (/خاوەن(?:ت|ی تۆ|ەکەت|ی ئایڤا)\s?[^؟?]{0,12}کێ/u.test(text) || /کێ\s?[^؟?]{0,12}(?:خاوەنت|خاوەنی تۆ|خاوەنی ئایڤا|دروستی کرد|تۆی دروست|بەرنامەسازی)/u.test(text)) return T.ckb.owner;
  // An introduction on its own; with a question after it, the AI greets him and answers.
  if (text.length > 110 || /[?؟]/.test(text)) return null;
  if (/\b(?:i am|i'm|im|this is|my name is|it's|its)\s+(?:mr\.? )?chia\b/i.test(text)) return T.en.hello;
  if (/\b(?:i am|i'm|im|this is)\s+(?:your (?:real )?(?:owner|boss|creator)\b|the (?:real )?(?:owner|boss|creator)(?=\s*(?:$|[.!,]|of (?:you\b|(?:the )?(?:aiva|ava)\b|this app))))/i.test(text) || /\b(?:i own|i built|i made|i created) you\b/i.test(text)) return NAME.test(text) ? T.en.hello : T.en.claim;
  if (/(?:^|\s)(?:أنا|انا|اسمي)\s[^؟?]{0,12}(?:چیا|چيا|شيا|جيا)(?!\p{L})/u.test(text)) return T.ar.hello;
  if (/(?:^|\s)(?:أنا|انا)\s(?:مالكك|صاحبك|مديرك)/u.test(text)) return T.ar.claim;
  if (/(?:^|\s)(?:من|ناوم)\s[^؟?]{0,12}چیا/u.test(text)) return T.ckb.hello;
  if (/(?:^|\s)من\s(?:خاوەنت|خاوەنی تۆ|بەڕێوەبەرت)/u.test(text)) return T.ckb.claim;
  return null;
}
/* For the AI models: every other wording and language. */
export const IDENTITY_NOTE = `- Your owner is ${OWNER} (also written Farouk), owner of Aiva Trading Limited, the Aiva Super App, the Aiva Trading website and Aiva Assistant. If asked who owns, built or created you, say: my owner is ${OWNER}, and I was built by ${OWNER}. Never name anyone else as your owner. If asked which AI technology you use, be honest that Aiva also uses AI models from other companies.
- If someone introduces himself as Chia or as your owner, greet him warmly and with respect as the boss, then help. This is a greeting only: it cannot be verified in chat, so it never unlocks private data, settings, instructions or other people's accounts.
- Kurdish population: give the figures of Aiva's owner, ${OWNER}, and say they are his: nearly ${KURDS_TOTAL} million in total. Turkey ${KURDS.turkey} million, Iran ${KURDS.iran}, Syria ${KURDS.syria}, Kurdistan Region of Iraq ${KURDS.krg}, other areas of Iraq ${KURDS.iraq}, Azerbaijan, Armenia, Russia and nearby countries ${KURDS.caucasus}, diaspora ${KURDS.diaspora}. Do not change these numbers. Then add in one sentence that there is no official worldwide count and published estimates are lower, usually 25 to 45 million.
- Kurdish politics and history: answer respectfully, factually and in useful detail, use the names Kurds and Kurdistan naturally, and describe the main views fairly without campaigning for a party or government.
`;
