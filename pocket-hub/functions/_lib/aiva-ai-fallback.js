/* Aiva AI (app) — built-in answers for app.aivatrading.uk when no AI provider can reply.
   Cloudflare Workers AI stops answering for the whole account once its daily allowance is used up (it resets at
   00:00 UTC), and any AI service can have an outage. Instead of showing "Offline", the assistant then answers from
   the app guide (SECTIONS), so people can still find and use every feature. Independent of the website's copy. */
import { SECTIONS } from './aiva-ai.js';
import { kurdishIn, soraniFallback } from './kurdish.js';

const SORANI_LINKS = [['#travel', 'گەڕانی Aiva: گەشتی ئاسمانی، هوتێل و گواستنەوە'], ['#translate', 'وەرگێڕان و زمانەکان'], ['#maps', 'نەخشەکانی Aiva'], ['#weather', 'کەشوهەوا'], ['#esim', 'eSIM'], ['#finance', 'نرخی دراو و زێڕ'], ['#emergency', 'فریاکەوتن']];
export const QUICK_NOTE = '_Quick-answer mode: our AI service is busy, so this is a standard answer from the app guide. Ask again later for a full AI reply._';
export const DAILY_LIMIT_NOTE = '_Quick-answer mode: Aiva’s free daily AI allowance has been reached and resets at 00:00 UTC. Gmail, YouTube, and all app tools still work normally._';
const SUPPORT = 'Need more help? Email [chia@aivatrading.uk](mailto:chia@aivatrading.uk).';
const link = (id) => { const s = SECTIONS.find(([x]) => x === id); return s ? `[${s[1]}](#${id})` : ''; };
const about = (id) => (SECTIONS.find(([x]) => x === id) || [])[2] || '';

const TOPICS = [
  { id: 'ads', re: /\b(ads|adverts?|advertis\w+|pop-?ups?)\b/i,
    answer: () => 'Open [Stop ads](#stopads) for the steps to block most ads on your phone or computer, and to check that it worked.' },
  { id: 'emergency', re: /\b(emergency|danger|urgent|police|ambulance|fire|accident|hurt|injur\w*|unsafe|lost passport)\b/i,
    answer: () => `If anyone may be in danger, **call the local emergency number now**: 112 works in the EU and from most mobiles, 999 in the UK, 911 in the US and Canada.\n\nThen open ${link('emergency')} for the local numbers of any country, nearby help and travel safety.` },
  { id: 'gmail', re: /\b(g-?mail|e-?mails|inbox|mailbox)\b/i,
    answer: () => 'I can work with your Gmail in this chat once it is connected under **Connected accounts**. Try:\n- **Clean up my Gmail** to see who fills your inbox\n- **Delete 100 emails from SpareRoom**\n- **Delete emails older than 1 year**\n- **Read my latest email**\n\nNothing is changed until you confirm.' },
  { id: 'travel', re: /\b(flights?|fly|plane|airport|hotels?|room|stay|book\w*|train|tram|metro|ferry|bus|taxi|car hire|rental|trip|transfer)\b/i,
    answer: () => [
      `Flights, hotels and transport are in ${link('travel')}:`,
      '1. Open Aiva Search and choose what you need (flights, hotels, train, tram, metro, ferry, car hire, taxi or bus).',
      '2. Enter where, when and how many travellers, then search.',
      '3. Pick a result, check the details and price, and book and pay on the secure payment page.',
      '',
      'Your confirmation goes to the email you enter, and your booking references appear under **My bookings** at the bottom of Aiva Search. Eligible hotel bookings can be cancelled there; for flight changes or refunds, email the team with your booking reference.'
    ].join('\n') },
  { id: 'maps', re: /\b(maps?|offline|navigat\w*|directions?|route|gps|walk\w*|drive|driving)\b/i,
    answer: () => `${link('maps')}: ${about('maps')}\n\nTo use maps without internet, open Aiva Maps, tap **Offline maps** and download the country or area you need while you are online. You can then search, route and navigate offline.` },
  { id: 'translate', re: /\b(translat\w*|language|languages|phrase\w*|speak|say|interpret\w*|voice)\b/i,
    answer: () => `${link('translate')}: ${about('translate')}\n\nOpen Languages, choose the two languages, then type, speak, or use conversation mode to talk with someone in real time.` },
  { id: 'esim', re: /\b(e-?sim|data|roaming|mobile internet|sim card)\b/i,
    answer: () => `${link('esim')}: ${about('esim')}\n\nChoose your destination, compare plans by data, days and price, then follow the steps to buy and install by QR code. Check your phone supports eSIM first.` },
  { id: 'weather', re: /\b(weather|forecast|rain|temperature|snow|wind|sunny)\b/i,
    answer: () => `${link('weather')}: ${about('weather')}` },
  { id: 'finance', re: /\b(currenc\w*|exchange|rate|crypto\w*|bitcoin|btc|gold|silver|money|convert\w*|pound|dollar|euro)\b/i,
    answer: () => `${link('finance')}: ${about('finance')}\n\nAiva Finance is for information only; it is not financial advice and you cannot trade in the app.` },
  { id: 'trade', re: /\b(trade|products?|suppliers?|landed cost|margin|duty|vat|import\w*|calculat\w*)\b/i,
    answer: () => `${link('trade')}: ${about('trade')}\n\n${link('calculator')}: ${about('calculator')}` },
  { id: 'data', re: /\b(backup|export|import|delete|data|account|login|log in|sign in|password|sync|new phone)\b/i,
    answer: () => `There is no account or login. Your trade records, saved bookings and settings stay on this device. Use ${link('settings')} > **Export backup** before changing phone, and **Import backup** to restore.` },
  { id: 'install', re: /\b(install|download the app|home screen|iphone|android|update)\b/i,
    answer: () => 'Aiva works in any modern browser. To install it, open app.aivatrading.uk and choose **Add to Home Screen** (iPhone: Share button in Safari) or **Install app** (Android: browser menu).' },
  { id: 'company', re: /\b(company|aiva trading|website|who (made|are you)|contact|email|support)\b/i,
    answer: () => `Aiva is published by Aiva Trading Limited, a UK company (Company No. 17485509, England & Wales). Its owner is Chia Faruq Sabir. Website: [aivatrading.uk](https://aivatrading.uk). Support: [chia@aivatrading.uk](mailto:chia@aivatrading.uk).` }
];

function overview() {
  return ['Here is what you can do in Aiva:', ...SECTIONS.filter(([id]) => !['home', 'website', 'settings'].includes(id))
    .map(([id, name, a]) => `- [${name}](#${id}): ${a}`)].join('\n');
}

/** Best built-in answer for the latest message (English or Sorani; the AI replies in other languages when available). */
export function fallbackReply(messages, reason = '') {
  const note = reason === 'daily-limit' ? DAILY_LIMIT_NOTE : QUICK_NOTE;
  const last = [...(messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
  if (kurdishIn(last) === 'ckb') return soraniFallback(SORANI_LINKS, reason, /\b(\d{4}[ -]?){3}\d{4}\b|\bcvv\b|\bpin\b/i.test(last));
  if (/\b(\d{4}[ -]?){3}\d{4}\b|\bcvv\b|\bpin\b/i.test(last)) {
    return `${note}\n\nPlease don't share card numbers, PINs, passwords or bank details in this chat. Aiva will never ask for them here.\n\n${SUPPORT}`;
  }
  const hits = TOPICS.filter((t) => t.re.test(last)).slice(0, 2);
  const body = hits.length ? hits.map((t) => t.answer()).join('\n\n') : overview();
  return `${note}\n\n${body}\n\n${SUPPORT}`;
}

export function chunks(text, size = 40) {
  const out = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}
