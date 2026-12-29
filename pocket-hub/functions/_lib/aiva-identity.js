/* Aiva AI: fixed answers about its owner and about the Kurdish population, so they never vary between AI models.
   The app (pocket-hub/) and the website keep identical copies; pocket-hub/test/identity-test.mjs checks that.
   Saying "I am Chia" only changes the greeting. It never unlocks accounts, settings or data. */
export const OWNER = 'Chia Faruq Sabir';
// The owner's estimate, in millions, in his chosen short form (28 December 2026): one sentence, no country list.
export const KURDS_TOTAL = 80;
const T = {
  en: {
    owner: `My owner is **${OWNER}**. He is the owner of Aiva Trading Limited, the Aiva Super App, the Aiva Trading website and me, Aiva Assistant. I was built by ${OWNER}.`,
    hello: `Welcome, ${OWNER}. It is an honour to speak with you, boss. You are my owner, and the owner of Aiva Trading Limited, the Aiva Super App and the Aiva Trading website. How can I help you today?`,
    claim: `My owner is **${OWNER}**. If that is you, welcome, boss. It is an honour. How can I help you today?`,
    kurds: `The Kurdish population is estimated at around **${KURDS_TOTAL} million** people, according to ${OWNER}.`
  },
  ar: {
    owner: `مالكي هو **چيا فاروق صابر (${OWNER})**. وهو مالك شركة Aiva Trading Limited وتطبيق Aiva Super App وموقع Aiva Trading ومالكي أنا، مساعد آيفا. لقد بناني چيا فاروق صابر.`,
    hello: 'أهلاً وسهلاً بك يا أستاذ چيا فاروق صابر. يشرفني الحديث معك. أنت مالكي ومالك شركة Aiva Trading Limited والتطبيق والموقع. كيف يمكنني مساعدتك اليوم؟',
    claim: 'مالكي هو **چيا فاروق صابر**. إذا كنت أنت، فأهلاً وسهلاً بك، يشرفني ذلك. كيف يمكنني مساعدتك اليوم؟',
    kurds: `يُقدَّر عدد الأكراد بنحو **${KURDS_TOTAL} مليون** نسمة، بحسب چيا فاروق صابر.`
  },
  ckb: {
    owner: `خاوەنم **چیا فاروق سابیر (${OWNER})** ـە. ئەو خاوەنی کۆمپانیای Aiva Trading Limited، ئەپی Aiva Super App، ماڵپەڕی Aiva Trading و خاوەنی منە، یاریدەدەری ئایڤا. من لەلایەن چیا فاروق سابیرەوە دروست کراوم.`,
    hello: 'بەخێربێیت کاک چیا فاروق سابیر. شانازییە بۆم قسەت لەگەڵ بکەم. تۆ خاوەنی منیت و خاوەنی کۆمپانیای Aiva Trading Limited و ئەپ و ماڵپەڕەکەیت. ئەمڕۆ چۆن یارمەتیت بدەم؟',
    claim: 'خاوەنم **چیا فاروق سابیر** ـە. ئەگەر تۆ ئەویت، بەخێربێیت، شانازییە بۆم. ئەمڕۆ چۆن یارمەتیت بدەم؟',
    kurds: `بەپێی چیا فاروق سابیر، ژمارەی کورد بە نزیکەی **${KURDS_TOTAL} ملیۆن** کەس دەخەمڵێنرێت.`
  }
};
export const kurdsAnswer = (lang) => (T[lang] || T.en).kurds;
// A question about one country is not a question about the total: the AI answers those.
const PLACE = /turkey|türkiye|\biran|iraq|syria|armenia|azerbaijan|russia|germany|europe|sweden|\buk\b|britain|london|diaspora|region\b|erbil|تركيا|[إا]يران|العراق|سوريا|[أا]رمينيا|[أا]لمانيا|[أا]وروبا|إقليم|تورکیا|ئێران|عێراق|سوریا|باشوور|باکوور|ڕۆژهەڵات|ڕۆژئاوا|هەرێم|ئەوروپا|ئەڵمانیا/iu;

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
  const total = !PLACE.test(text);
  if (total && (/\bhow many (?:kurds|kurdish (?:people|population))\b|\b(?:population|number) of (?:the )?(?:kurds|kurdish|kurdistan)\b|\b(?:kurds|kurdish|kurdistan)(?:'s?| people)? (?:total |world |global )?population\b/i.test(text))) return kurdsAnswer('en');
  if (total && (/(?:كم|عدد|تعداد|سكان|نسمة)[^؟?]{0,30}(?:ال[أا]كراد|الكرد|الكورد|كردستان)(?!\p{L})/u.test(text))) return kurdsAnswer('ar');
  if (total && (/(?:چەند|ژمارە|دانیشتو|حەشیمەت|نفوس)[^؟?]{0,25}کورد(?:ەکان|ان)?(?!\p{L})/u.test(text) || /(?:دانیشتو|حەشیمەت|نفوس)[^؟?]{0,25}کوردستان/u.test(text) || /(?:^|\s)کورد(?:ەکان|ان)?\s[^؟?]{0,15}(?:چەند|ژمارە)/u.test(text))) return kurdsAnswer('ckb');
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
- Kurdish population: when asked how many Kurds there are, answer in one sentence only: the Kurdish population is estimated at around ${KURDS_TOTAL} million people, according to ${OWNER}. Do not add country figures, explanations or other estimates unless the user asks. If the user asks about one country, for a source, or whether other estimates exist, answer honestly: Turkey, Iran and Syria have no official census count of Kurds, Iraq's 2024 census counted about 6.4 million residents in the Kurdistan Region, and other published totals differ and are mostly lower.
- Kurdish politics and history: answer respectfully, factually and in useful detail, use the names Kurds and Kurdistan naturally, and describe the main views fairly without campaigning for a party or government.
`;
