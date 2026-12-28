import { identityReply } from './aiva-identity.js';
import { CORE, WORLD, VARIANTS } from './language-catalog.js';

const APP = 'https://app.aivatrading.uk';
const SITE = 'https://aivatrading.uk';
const TARGETS = {
  home: ['/', 'home'], maps: [APP + '/#maps', 'maps', 'aiva maps', 'directions'],
  travel: [APP + '/#travel', 'travel', 'flights', 'hotels', 'aiva search'],
  translate: [APP + '/#translate', 'translation', 'translate', 'languages', 'aiva translate'],
  esim: [APP + '/#esim', 'esim', 'aiva esim'], finance: [APP + '/#finance', 'finance', 'aiva finance'],
  weather: ['/weather.html', 'weather', 'aiva weather'], trade: [APP + '/#trade', 'trade'],
  calculator: [APP + '/#calculator', 'calculator'], emergency: [APP + '/#emergency', 'emergency'],
  settings: [APP + '/#settings', 'settings'], website: [SITE + '/', 'website', 'aiva trading website'],
  shop: ['/shop.html', 'shop', 'store', 'shopping'], company: ['/company.html', 'company'],
  buying: ['/buying-guide.html', 'buying guide'], enquiry: ['/#enquiry', 'enquiry', 'sourcing brief planner']
};
const SECTION_IDS = new Set(['home', 'translate', 'trade', 'calculator', 'travel', 'weather', 'maps', 'esim', 'finance', 'emergency', 'settings']);
const normalize = (value) => value.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
const languageCodes = new Map([...CORE, ...WORLD, ...VARIANTS].flatMap(([code, name]) => (
  [[normalize(code), code], [normalize(name), code]]
)));
const navigationAliases = {
  boutique: 'shop', tienda: 'shop', geschäft: 'shop', المتجر: 'shop',
  carte: 'maps', cartes: 'maps', mapa: 'maps', mapas: 'maps', karte: 'maps', الخريطة: 'maps', الخرائط: 'maps',
  voyages: 'travel', viajes: 'travel', reisen: 'travel', السفر: 'travel',
  traduction: 'translate', traducción: 'translate', übersetzung: 'translate', الترجمة: 'translate',
  paramètres: 'settings', configuración: 'settings', einstellungen: 'settings', الإعدادات: 'settings'
};

const bounded = (value, length) => typeof value === 'string' && value.trim().length <= length ? value.trim() : '';
const dictatedAddress = (value) => value.trim().replace(/\s+at\s+/gi, '@').replace(/\s+dot\s+/gi, '.');
const date = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value;
const pattern = /^please\s+/i;
const requestText = (value) => value.trim().replace(pattern, '');

/* Everyday Gmail requests. They are understood here, without an AI model, so mail stays private. Every change is
   previewed and confirmed by the user before it happens. */
function mailQuery(object, exact) {
  const m = /^(?:(?:all|my|the|any|of|every|a|an)\s+)*(?:(latest|last|newest|recent|new|unread|sent|drafts?|spam|junk|trash|bin|important|promotions?|promotional|marketing|social|starred|today['’]s)\s+)?(?:gmail\s+)?(?:e-?mails?|messages?|mail|inbox)(?:\s+(with\s+attachments?))?(?:\s+(from|about|matching|with (?:the )?subject)\s+(.+))?$/i.exec(object.trim());
  if (!m || (!m[1] && !m[2] && !m[3])) {
    if (exact) return '';
    const folder = /^(?:(?:all|my|the)\s+)*(?:gmail\s+)?(drafts?|spam|junk|trash|bin)$/i.exec(object.trim());
    if (folder) {
      const f = folder[1].toLowerCase();
      return /^draft/.test(f) ? 'in:drafts' : /^(?:spam|junk)$/.test(f) ? 'in:spam' : 'in:trash';
    }
    return '';
  }
  const kind = (m[1] || '').toLowerCase(), parts = [];
  if (/^(?:latest|last|newest|recent|new)$/.test(kind)) { if (exact) return ''; if (!m[2] && !m[3]) parts.push('in:inbox'); }
  else if (kind === 'unread') parts.push('is:unread');
  else if (kind === 'sent') { if (exact) return ''; parts.push('in:sent'); }
  else if (/^draft/.test(kind)) { if (exact) return ''; parts.push('in:drafts'); }
  else if (/^(?:spam|junk)$/.test(kind)) { if (exact) return ''; parts.push('in:spam'); }
  else if (/^(?:trash|bin)$/.test(kind)) { if (exact) return ''; parts.push('in:trash'); }
  else if (kind === 'important') { if (exact) return ''; parts.push('is:important'); }
  else if (kind === 'starred') parts.push('is:starred');
  else if (kind === 'social') parts.push('category:social');
  else if (/^today/.test(kind)) parts.push('newer_than:1d');
  else if (kind) parts.push('category:promotions');
  if (m[2]) parts.push('has:attachment');
  if (m[3]) {
    const value = m[4].replace(/[.!?]+$/, '').replace(/["“”(){}]/g, '').trim();
    if (!value) return '';
    if (/^from$/i.test(m[3])) {
      const sender = dictatedAddress(value);
      if (/^[^\s<>@]+@[^\s<>@]+\.[A-Za-z]{2,}$/.test(sender)) parts.push('from:' + sender);
      // A name such as Amazon is fine; "from last week" or "from everyone I don't like" needs a question first.
      else if (value.length > 40 || /\b(?:last|yesterday|today|week|month|year|everyone|anyone|people|and|or|not|don['’]?t|before|after|that|who)\b/i.test(value)) return '';
      else {
        // Senders often join their name: "spare room" is SpareRoom <...@spareroom.co.uk>, which Gmail treats as one word.
        const joined = value.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
        parts.push(/\s/.test(value) && joined ? '{from:"' + value + '" from:' + joined + '}' : 'from:"' + value + '"');
      }
    } else if (/^with/i.test(m[3])) parts.push('subject:"' + value + '"');
    else parts.push(/^matching$/i.test(m[3]) ? m[4].trim() : '"' + value + '"');
  }
  return parts.join(' ');
}
/* "Remove the ads from my phone", typed or spoken, in English, Arabic or Kurdish. Marketing, coding and email requests are not this. */
export function adsCommand(value) {
  const text = String(value || '').normalize('NFKC').replace(/[\u064B-\u0652\u0640]/g, '').trim();
  if (!text || text.length > 240) return null;
  if (/ad-?\s?block|campaign|adsense|admob|ad ?words|google ads|my (?:own )?ad\b|budget|\b(?:code|css|html|function|script|e-?mails?|gmail|inbox|post|listing|customers?|business|create|make an?|write|design|translate|don['’]?t|do not|never)\b|حملة|بريد|ایمەیل|ئیمەیڵ/iu.test(text)) return null;
  const AD = "(?:ads?|adds|adverts?|advertis\\w+|pop[- ]?ups?)";
  if (new RegExp("\\b(?:remove|stop|block|delete|disable|hide|kill|clear|turn(?:ing)? off|get(?:ting)? rid of|removing|stopping|blocking)\\b[^.?!]{0,40}?\\b" + AD + "\\b", 'i').test(text)
    || new RegExp("\\b(?:no more|too many|annoying|unwanted)\\s+" + AD + "\\b", 'i').test(text)
    || new RegExp("\\b" + AD + "\\b[^.?!]{0,20}\\b(?:keep|keeps) (?:popping|coming|showing|appearing)", 'i').test(text)) return { kind: 'ads', lang: 'en' };
  if (/(?:[أا]وقف|[إا]يقاف|وقف|احذف|حذف|امنع|منع|[أا]زل|[إا]زالة|احجب|حجب|تعطيل|شيل)[^.؟!]{0,30}[إا]علان/u.test(text)) return { kind: 'ads', lang: 'ar' };
  if (/[رڕ][ێی]کلام[^.؟!]{0,50}(?:لا\s?ب|بوەست|ڕا\s?ب?گر|را\s?ب?گر|بس[ڕر]|نەه[ێی]|بلۆک|بکوژ|داب?خ)/u.test(text) || /(?:لاب|لابردن|وەستان|[ڕر]اگرتن|بلۆک|س[ڕر]ینەوە)[^.؟!]{0,30}[رڕ][ێی]کلام/u.test(text)) return { kind: 'ads', lang: 'ckb' };
  return null;
}
function mailCommand(text) {
  const act = (action, args) => ({ kind: 'external', action: 'gmail.' + action, args });
  const address = (value) => { const a = dictatedAddress(value); return /^[^\s<>@]+@[^\s<>@]+\.[A-Za-z]{2,}$/.test(a) ? a : ''; };
  const title = (body) => { const words = body.replace(/\s+/g, ' ').trim().split(' '); return words.slice(0, 8).join(' ').slice(0, 70) + (words.length > 8 ? '…' : ''); };
  let m = /^(?:(send|write|draft|compose|create|prepare)\s+)?(?:(?:a|an|the)\s+)?(?:(draft)\s+)?(?:gmail\s+)?(?:e-?mail|message|draft|gmail)\s+(?:to\s+)?(\S+@\S+|\S+ at \S+(?: dot \S+)+)[,\s]+(?:(?:with\s+)?subject(?:\s*:\s*|\s+)([^\n]+?)[,\s]+(?:body|message)(?:\s*:\s*|\s+)|(?:saying|to say|that says|and say)(?:\s*:\s*|\s+))([\s\S]+)$/i.exec(text);
  if (m && address(m[3])) {
    const draft = m[2] || /^(?:draft|compose|write|prepare|create)$/i.test(m[1] || '') || /^(?:a\s+)?draft\b/i.test(text);
    return act(draft ? 'draft' : 'send', { to: address(m[3]), subject: m[4] || title(m[5]), body: m[5] });
  }
  if ((m = /^reply\s+to\s+(.+?)\s+(?:saying|to say|and say|with the message)(?:\s*:\s*|\s+)([\s\S]+)$/i.exec(text))) {
    const query = mailQuery(m[1]) || (address(m[1]) ? 'from:' + address(m[1]) : '');
    if (query) return act('reply', { query, body: m[2] });
  }
  if ((m = /^(?:create|make|add)\s+(?:a\s+)?(?:new\s+)?(?:gmail\s+)?label\s+(?:called\s+|named\s+)?["“]?([^"“”\n]{1,100}?)["”]?[.!]?$/i.exec(text))) return act('newlabel', { label: m[1] });
  if ((m = /^mark\s+(.+?)\s+as\s+(read|unread)[.!]?$/i.exec(text))) {
    const query = mailQuery(m[1], true); if (query) return act(/^read$/i.test(m[2]) ? 'markread' : 'markunread', { query });
  }
  if ((m = /^(?:restore|recover|undelete)\s+(.+?)(?:\s+from\s+(?:the\s+)?(?:trash|bin))?[.!]?$/i.exec(text))) {
    const query = mailQuery(m[1], true); if (query) return act('restore', { query });
  }
  if ((m = /^(star|unstar|archive|delete|trash|remove|move)\s+(.+?)(\s+to\s+(?:the\s+)?(?:trash|bin))?[.!]?$/i.exec(text)) && (!/^move$/i.test(m[1]) || m[3])) {
    const query = mailQuery(m[2], true), verb = m[1].toLowerCase();
    if (query) return act(/^(?:star|unstar|archive)$/.test(verb) ? verb : 'trash', { query });
  }
  if ((m = /^(?:read|open)\s+(?:me\s+|out\s+)?(.+?)(?:\s+(?:to me|out loud|aloud))?[.!?]*$/i.exec(text))) {
    const query = mailQuery(m[1]); if (query) return act('read', { query });
  }
  if ((m = /^(?:show|list|find|check|get|search|what are|do i have)\s+(?:me\s+|for\s+)?(.+?)[.!?]*$/i.exec(text))) {
    const query = mailQuery(m[1]); if (query) return act('search', { query });
  }
  if (/^(?:check|show|list|open)\s+(?:me\s+)?(?:my\s+)?(?:gmail|e-?mails?|inbox|mailbox)[.!?]*$/i.test(text)
    || /^what\s+(?:g-?mail\s+)?e-?mails?\s+do\s+i\s+have[.!?]*$/i.test(text)) {
    return act('search', { query: 'in:inbox' });
  }
  return null;
}

/* Clean-up requests in everyday or dictated words: "delete 100 emails from my Gmail like spare room", "clear the
   SpareRoom emails", "delete emails older than 1 year". Returns a plain sentence for the rules below, plus the number
   and age asked for. Which mail is meant is never guessed: anything unclear lists the inbox by sender instead. */
const VAGUE = /^(?:old|unwanted|useless|junk|spam|unnecessary|unneeded|some|any|these|those|few|many|other|more|important|big|large|duplicate|read|extra|random|all|my|the|a|an|of|gmail|bulk|\d+)$/i;
function tidyCleanup(value, recentGmail) {
  let text = value.replace(/[.!?]+$/, '').replace(/^(?:erase|clear(?: out)?|clean(?: up| out)?|get rid of|bin)\s+/i, 'delete ');
  if (!/^(?:delete|trash|remove|move|archive)\s/i.test(text)) return { text: value };
  if (recentGmail) text = text.replace(/\s+ones$/i, ' emails');
  let limit, age = '', newest = false;
  text = text.replace(/\s+(?:that (?:are|is) |which are )?older than\s+(\d{1,3}|an?|one)\s+(day|week|month|year)s?\b/i, (all, n, unit) => {
    const count = Number(n) || 1;
    age = 'older_than:' + (/week/i.test(unit) ? count * 7 + 'd' : count + unit[0].toLowerCase());
    return '';
  });
  text = text.replace(/^(\w+\s+(?:(?:all|my|the|about|around|up to|another)\s+)*)(?:(last|latest|newest|recent)\s+)?(\d{1,5})\s+(?:of\s+)?/i, (all, verb, recent, n) => {
    limit = Number(n); newest = !!recent;
    return verb;
  });
  if (!limit) text = text.replace(/^(\w+\s+(?:(?:my|the)\s+)*)(?:last|latest|newest)\s+(?=(?:gmail\s+)?(?:e-?mail|message)\b)/i, (all, verb) => { limit = 1; newest = true; return verb; });
  text = text.replace(/\s+(?:in|from|on)\s+(?:my\s+)?(?:g-?mail|inbox|mailbox)(?:\s+account)?$/i, '')
    .replace(/\s+(?:from|in|on)\s+my\s+\S+(?:\s+account)?\s+(?:like|such as|for example|from)\s+/i, ' from ')
    .replace(/\b(e-?mails?|messages?)\s+(?:like|such as|by)\s+/i, '$1 from ')
    .replace(/(\sfrom\s.+?)\s+(?:g-?mails?|e-?mails?|messages?)$/i, '$1').replace(/(\sfrom\s)the\s+/i, '$1');
  const bare = /^(\w+)\s+(?:(?:all|my|the|of)\s+)*(?:gmail\s+)?(?:e-?mails?|messages?)(?:\s+to\s+(?:the\s+)?(?:trash|bin))?$/i.exec(text);
  if (bare && (newest || age)) return { query: ['in:inbox', age].filter(Boolean).join(' '), limit, archive: /^archive$/i.test(bare[1]) };
  const named = /^(\w+)\s+(?:(?:all|my|the|of)\s+)*(.{2,40}?)\s+(?:gmail\s+)?(?:e-?mails|messages)((?:\s+to\s+(?:the\s+)?(?:trash|bin))?)$/i.exec(text);
  if (named && !bare && !mailQuery(named[2] + ' emails', true) && !named[2].split(/\s+/).some((word) => VAGUE.test(word))) {
    text = named[1] + ' emails from ' + named[2] + named[3];
  }
  return { text, limit, age };
}

const overview = { kind: 'external', action: 'gmail.overview', args: {} };
function gmailCommand(messages) {
  const original = messages.at(-1).content;
  // Mail is left alone when told so, and "delete my Gmail account" is not a request to clear mail.
  if (/\b(?:do not|don['’]?t|never)\s+(?:delete|remove|trash|clear|archive)\b/i.test(original)
    || /\b(?:delete|remove|close)\s+(?:my\s+)?(?:gmail|google|e-?mail)\s+account\b/i.test(original)) return null;
  const recentGmail = messages.slice(-4, -1).some(({ content }) => /(?<![\w@.])gmail\b(?!\.)/i.test(content));
  const said = requestText(original).replace(/^(?:(?:ok(?:ay)?|yes|and|now|then)[,\s]+)+/i, '')
    .replace(/^(?:(?:can|could|would|will) you(?: please)?|i (?:want|need) you to|i['’]d like you to)\s+/i, '').replace(/\s+(?:please|for me)[.!?]*$/i, '');
  const tidy = tidyCleanup(said, recentGmail);
  const amount = tidy.limit ? { limit: Math.min(tidy.limit, 500) } : {};
  if (tidy.query) return { kind: 'external', action: tidy.archive ? 'gmail.archive' : 'gmail.trash', args: { query: tidy.query, ...amount } };
  const plan = mailRules(tidy.text === said ? messages : [...messages.slice(0, -1), { role: 'user', content: tidy.text }], recentGmail)
    || followUp(messages);
  if (plan?.kind === 'connect' && plan.intent === 'trash') return overview;
  if (/^gmail\.(?:trash|archive)$/.test(plan?.action)) {
    return { ...plan, args: { ...plan.args, query: [plan.args.query, tidy.age].filter(Boolean).join(' '), ...plan.args.limit ? {} : amount } };
  }
  return plan;
}

/* The answer to "which emails?": a name on its own, or "you check it yourself". */
function followUp(messages) {
  const intent = /^Gmail criteria for (trash|archive|search)$/.exec(messages.at(-2)?.content || '')?.[1];
  if (!intent) return null;
  const input = requestText(messages.at(-1).content).replace(/[.!]+$/, '');
  if (/\?$/.test(input) || /^(?:no|nope|nothing|cancel|stop|never\s?mind|thanks?|thank you|hi|hello|hey|ok|okay|yes|what|why|how|when|where|who|which|is|are|can|could|do|does|open|show|translate|find|book|tell|write)\b/i.test(input)
    && !/\b(?:check|look|access|yourself|your self)\b/i.test(input)) return null;
  if (intent === 'trash' && /\b(?:you|yourself|your self|check|look|access|anything|everything|all of (?:it|them)|junk|spam|whatever|unwanted|old)\b/i.test(input)) return overview;
  const count = /^(?:(?:the|last|newest)\s+)*(\d{1,5})\s+/.exec(input);
  const name = input.slice(count ? count[0].length : 0).replace(/^(?:(?:just|only|all|the|e-?mails?|messages?|from|like)\s+)+/i, '')
    .replace(/\s+(?:g-?mails?|e-?mails?|messages?|ones?)$/i, '').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N}&.'’ -]{1,39}$/u.test(name) || name.split(/\s+/).length > 3) return null;
  const query = mailQuery('emails from ' + name, true);
  return query ? { kind: 'external', action: 'gmail.' + intent, args: { query, ...count && Number(count[1]) && intent !== 'search' ? { limit: Math.min(Number(count[1]), 500) } : {} } } : null;
}

function mailRules(messages, recentGmail) {
  const input = requestText(messages.at(-1).content);
  const gmail = /(?<![\w@.])gmail\b(?!\.)/i;
  const hasGmail = gmail.test(input);
  const text = input
    .replace(/^(?:(?:can|could|would|will) you(?: please)?|i (?:want|need) you to|i['’]d like you to)\s+/i, '')
    .replace(/^(?:access|open|connect to) (?:my )?gmail(?: account)? and\s+/i, '')
    .replace(/\s+(?:in|from|on) (?:my )?gmail(?: account)?[.!?]*$/i, '');
  const panel = (intent) => ({ kind: 'connect', provider: 'gmail', intent });
  if (/^(?:connect|link|access|open|give (?:you|aiva) access to)\s+(?:(?:my|to)\s+)?(?:gmail|e-?mail)(?:\s+account)?[.!?]*$/i.test(text)) {
    return panel();
  }

  let m;
  if ((m = /^(?:search(?:\s+(?:my|in))?\s+gmail\s+(?:for\s+)?|find\s+gmail\s+(?:e-?mails?|messages?)\s+(?:matching\s+)?)(.+)$/i.exec(text))) {
    const query = m[1].trim();
    if (/^for[.!?]*$/i.test(query)) return panel('search');
    return { kind: 'external', action: 'gmail.search', args: { query } };
  }
  if ((m = /^(move|trash|delete|remove|archive)\s+(?:(?:all|my|the)\s+)*(?:gmail\s+)?(?:e-?mails?|messages?)\s+(matching|from|with (?:the )?subject)\s+(.+)$/i.exec(text))) {
    const destination = /\s+to\s+(?:the\s+)?(?:trash|bin)[.!]?$/i;
    if (/^move$/i.test(m[1]) && !destination.test(m[3])) return null;
    const match = m[3].replace(destination, '').replace(/^["“]|["”]$/g, '').trim();
    const intent = /^archive$/i.test(m[1]) ? 'archive' : 'trash';
    let query = match;
    if (/^from$/i.test(m[2])) {
      const sender = dictatedAddress(match.replace(/[.!?]$/, ''));
      if (!/^[^\s<>@]+@[^\s<>@]+\.[A-Za-z]{2,}$/.test(sender)) {
        const named = mailQuery('emails from ' + match, true);
        return named ? { kind: 'external', action: 'gmail.' + intent, args: { query: named } } : panel(intent);
      }
      query = 'from:' + sender;
    } else if (/^with /i.test(m[2])) {
      query = 'subject:"' + match.replace(/["“”]/g, '') + '"';
    }
    return { kind: 'external', action: 'gmail.' + intent, args: { query } };
  }
  if ((m = /^label\s+(?:my\s+)?(?:gmail\s+)?(?:e-?mails?|messages?)\s+matching\s+(.+?)\s+(?:as|with)\s+(.+)$/i.exec(text))) {
    return { kind: 'external', action: 'gmail.label', args: { query: m[1], label: m[2] } };
  }
  if ((m = /^send\s+(?:(?:a|an)\s+)?(?:gmail(?:\s+message)?|e-?mail(?:\s+(?:via|with)\s+gmail)?)\s+to\s+(.+?)[,\s]+subject(?:\s*:\s*|\s+)([^\n]+?)[,\s]+body(?:\s*:\s*|\s+)([\s\S]+)$/i.exec(text))) {
    return { kind: 'external', action: 'gmail.send', args: { to: dictatedAddress(m[1]), subject: m[2], body: m[3] } };
  }

  const everyday = mailCommand(text);
  if (everyday) return everyday;

  const mailbox = hasGmail || /\b(?:e-?mails?|mailbox|inbox)\b/i.test(input);
  if (mailbox) {
    if (/\b(?:trash|delete|remove|clear|clean up)\b/i.test(input)) return panel('trash');
    if (/\barchive\b/i.test(input)) return panel('archive');
    if (/\b(?:label|organize|organise|sort)\b/i.test(input)) return panel('label');
    if (/\b(?:send|draft|compose|reply)\b/i.test(input)) return panel('send');
    if (/\b(?:search|find|show|look for|read)\b/i.test(input)) return panel('search');
    if (hasGmail && /\b(?:access|connect|sign in|log in|password|authorization|permission)\b/i.test(input)) return panel();
  }

  if (recentGmail && /\b(?:access|permission|authorize|authorise)\b/i.test(input)
    && /^(?:ok(?:ay)?|yes|sure|i (?:can|will)|how do i|give|grant|connect|authorize|authorise)\b/i.test(input)) return panel();

  const pending = /^Gmail criteria for (trash|archive|search)$/.exec(messages.at(-2)?.content || '');
  if (pending) {
    const sender = dictatedAddress(input.replace(/^from\s*[: ]\s*/i, '').replace(/[.!?]$/, ''));
    const subject = /^(?:with (?:the )?)?subject[:\s]+["“]?([^"“”]+)["”]?[.!?]*$/i.exec(input);
    const dated = /^(before|after)[:\s]+(\d{4}-\d{2}-\d{2})[.!?]*$/i.exec(input);
    let query = '';
    if (/^[^\s<>@]+@[^\s<>@]+\.[A-Za-z]{2,}$/.test(sender)) query = 'from:' + sender;
    else if (subject) query = 'subject:"' + subject[1].trim() + '"';
    else if (dated && date(dated[2])) query = dated[1].toLowerCase() + ':' + dated[2];
    if (query) return { kind: 'external', action: 'gmail.' + pending[1], args: { query } };
  }
  return null;
}

function command(input) {
  const text = requestText(input);
  let m = /^(?:open|go to|take me to|navigate to|ouvre(?:z)?|va(?:s)? à|abre|ve a|öffne|geh zu|افتح|اذهب إلى)\s+(.+?)[.!؟]?$/iu.exec(text);
  if (m) {
    const target = normalize(m[1]).replace(/^(?:(?:the|le|la|les|el|los|las|die|das|den|zu)\s+|l['’])/u, '')
      .replace(/\s+(?:page|section)$/, '');
    const id = Object.keys(TARGETS).find((key) => TARGETS[key].slice(1).includes(target))
      || (Object.hasOwn(navigationAliases, target) ? navigationAliases[target] : '');
    if (id) return { kind: 'navigate', target: id };
  }
  if (/^(?:run\s+)?(?:browser|device)(?:\s+and\s+app)?\s+diagnostics[.!]?$/i.test(text)
    || /^(?:check|test) (?:my |the )?(?:browser|microphone|internet|connection)[.!]?$/i.test(text)) return { kind: 'diagnose' };
  if ((m = /^translate\s+([\s\S]+?)\s+(?:into|to)\s+([\p{L}][\p{L}\s()\-\d]{0,45})[.!?]?$/iu.exec(text))) {
    const target = languageCodes.get(normalize(m[2]));
    if (target) return { kind: 'translate', text: m[1].replace(/^["“]|["”]$/g, ''), target };
  }
  if ((m = /^(?:find|search(?:\s+for)?|show(?:\s+me)?)\s+(?:one-way\s+)?flights?\s+(?:from\s+)?(.+?)\s+to\s+(.+?)\s+on\s+(\d{4}-\d{2}-\d{2})(?:\s+(?:return(?:ing)?(?:\s+on)?)\s+(\d{4}-\d{2}-\d{2}))?(?:\s+for\s+([1-9])\s+adults?)?[.!?]?$/i.exec(text))) {
    return { kind: 'flights', from: m[1], to: m[2], depart: m[3], returnDate: m[4], adults: Number(m[5] || 1) };
  }
  if ((m = /^(?:find|search(?:\s+for)?|show(?:\s+me)?)\s+hotels?\s+in\s+(.+?)\s+(?:from|check-in)\s+(\d{4}-\d{2}-\d{2})\s+(?:to|check-out)\s+(\d{4}-\d{2}-\d{2})(?:\s+for\s+([1-9])\s+adults?)?[.!?]?$/i.exec(text))) {
    return { kind: 'hotels', place: m[1], checkin: m[2], checkout: m[3], adults: Number(m[4] || 1) };
  }
  if ((m = /^(?:search(?:\s+the)?\s+(?:aiva\s+)?(?:shop|catalogue|catalog)\s+for|find(?:\s+me)?\s+(?:products|items)\s+for)\s+(.+)$/i.exec(text))) {
    return { kind: 'shop', query: m[1] };
  }
  if ((m = /^(?:search\s+youtube\s+(?:for\s+)?|youtube\s+search\s+(?:for\s+)?|find\s+(?:videos?\s+)?on\s+youtube\s+(?:about|for)\s+)(.+)$/i.exec(text))) {
    return { kind: 'external', action: 'youtube.search', args: { query: m[1].trim() } };
  }
  if ((m = /^(?:watch|play|find)\s+(.+?)\s+on\s+youtube[.!?]*$/i.exec(text))) {
    return { kind: 'external', action: 'youtube.search', args: { query: m[1].trim() } };
  }
  if (/^(?:show|list|find)\s+(?:me\s+)?(?:my\s+)?youtube\s+channels?[.!?]?$/i.test(text)) return { kind: 'external', action: 'youtube.channels', args: {} };
  if (/^(?:show|list|find)\s+(?:me\s+)?(?:my\s+)?facebook\s+pages?[.!?]?$/i.test(text)) return { kind: 'external', action: 'facebook.pages', args: {} };
  if ((m = /^(?:show|list|find)\s+(?:me\s+)?(?:recent\s+)?facebook\s+(?:page\s+)?posts(?:\s+(?:on|for|from)\s+(?:page\s+)?(\d{1,30}))?[.!?]?$/i.exec(text))) {
    return { kind: 'external', action: 'facebook.posts', args: m[1] ? { pageId: m[1] } : {} };
  }
  if ((m = /^(?:(?:can|could|would|will) you(?: please)?\s+)?(?:connect|link|access|open|give (?:you|aiva) access to)\s+(?:(?:my|to)\s+)?(gmail|youtube|facebook)(?:\s+account)?[.!?]?$/i.exec(text))) return { kind: 'connect', provider: m[1].toLowerCase() };
  return null;
}

const PLANNER = 'Classify only an explicit request for an Aiva tool. Output one JSON object only. For a question, ambiguous, negated, hypothetical, quoted or unsupported request return {"kind":"none"}. Never invent missing values or dates. Latest user message only. Tools: navigate {target:home,maps,travel,translate,esim,finance,weather,trade,calculator,emergency,settings,website,shop,company,buying,enquiry}; translate {text,target (BCP47 code)}; flights {from,to,depart (YYYY-MM-DD),returnDate (optional),adults}; hotels {place,checkin,checkout,adults}; shop {query}; diagnose {}; external {action:gmail.search|youtube.search|youtube.channels|facebook.pages|facebook.posts,args:{query or pageId where applicable}}. For incomplete explicit flight/hotel requests choose the corresponding kind with empty missing fields. Do not plan external writes.';

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); })
  ]).finally(() => clearTimeout(timer));
}

async function classify(input, env, mode, onClassify, voice) {
  // Non-English commands and more flexible phrasing can use the configured model.
  // Mail text, recipient addresses and mutation requests stay out of this classifier.
  if (!env.AI?.run || /\b(?:e-?mail|mail|send|forward|reply|subject|body|enviar|envoyer)\b|@|[\w.-]+\.[a-z]{2,}\b/i.test(input)) return null;
  const looksLikeCommand = /^(?:please\s+)?(?:open|go to|take me|navigate|translate|find|search|show|list|check|test|run|book|look for|can you)\b/i.test(input);
  if (!looksLikeCommand && mode === 'en' && /^[\x00-\x7F]*$/.test(input)) return null;
  if (voice && !looksLikeCommand && (input.length > 160 || /[?؟？]\s*$/.test(input))) return null; // spoken talk or a question, not a command
  const model = env.AIVA_AI_WORKERS_MODEL || '@cf/google/gemma-4-26b-a4b-it';
  onClassify?.();
  try {
    const out = await withTimeout(env.AI.run(model, {
      messages: [{ role: 'system', content: PLANNER }, { role: 'user', content: input }],
      response_format: { type: 'json_object' }, max_tokens: 280, temperature: 0,
      ...(/gemma-4/.test(model) ? { chat_template_kwargs: { enable_thinking: false } } : {})
    }), voice ? 1500 : 4000); // the reply is being prepared meanwhile, so a slow check must not hold it back
    return typeof out?.response === 'string' ? JSON.parse(out.response) : out?.response;
  } catch { return null; }
}

function response(delta, event) {
  const events = [...(delta ? [{ delta }] : []), ...(event ? [event] : []), { done: true }];
  return new Response(events.map((entry) => 'data: ' + JSON.stringify(entry) + '\n\n').join(''), {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

async function loadJson(path, host, fetcher, params, body) {
  const url = new URL(path, host);
  if (params) for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') url.searchParams.set(key, value);
  const res = await fetcher(url, {
    signal: AbortSignal.timeout(22000),
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => ({ error: 'The service returned an unreadable response.' }));
  return res.ok ? data : { error: data.error || 'The service could not complete the request.' };
}

const money = (amount, currency) => {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || !/^[A-Z]{3}$/.test(currency || '')) return '';
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amount); } catch { return ''; }
};

const result = (kind, title, items, summary) => response(summary, { result: { kind, title, items } });

async function travel(plan, fetcher) {
  const adults = Number.isInteger(plan.adults) && plan.adults >= 1 && plan.adults <= 9 ? plan.adults : 1;
  const place = (name) => loadJson('/api/travel/place', APP, fetcher, { q: name });
  if (plan.kind === 'flights') {
    const from = bounded(plan.from, 100), to = bounded(plan.to, 100);
    if (!from || !to || !date(plan.depart) || (plan.returnDate && (!date(plan.returnDate) || plan.returnDate < plan.depart))) {
      return response('Give me the departure and destination cities or airport codes, a departure date (YYYY-MM-DD), and a return date if needed.');
    }
    const [origin, destination] = await Promise.all([place(from), place(to)]);
    if (!origin.code || !destination.code) return response('I could not identify both airports. Try the airport codes, such as LHR and JFK.');
    const data = await loadJson('/api/travel/flights', APP, fetcher, {
      from: origin.code, to: destination.code, depart: plan.depart, return: plan.returnDate, adults
    });
    if (data.error || data.configured === false) return response(data.error || 'Live flight searches are currently unavailable.');
    const items = (Array.isArray(data.offers) ? data.offers : []).slice(0, 6).map((offer) => ({
      title: (offer.airline || offer.carrier || `${origin.code} to ${destination.code}`).toString(),
      detail: [money(offer.price, offer.currency), offer.slices?.[0]?.departing].filter(Boolean).join(' · '),
      url: APP + '/#travel'
    }));
    return result('flights', `${origin.code} to ${destination.code}`, items,
      items.length ? (data.testMode ? 'These are sandbox fares. Open Aiva Search for booking availability.' : 'Flight offers from Aiva Search. Recheck the fare before booking.') : 'Aiva Search returned no flight offers.');
  }
  const destination = bounded(plan.place, 100);
  if (!destination || !date(plan.checkin) || !date(plan.checkout) || plan.checkout <= plan.checkin) {
    return response('Give me the destination city, check-in date and check-out date (YYYY-MM-DD).');
  }
  const location = await place(destination);
  if (!Number.isFinite(location.lat) || !Number.isFinite(location.lon)) return response('I could not find that destination. Try adding the country.');
  const data = await loadJson('/api/travel/hotels', APP, fetcher, {
    lat: location.lat, lon: location.lon, checkin: plan.checkin, checkout: plan.checkout, adults
  });
  if (data.error) return response(data.error);
  const items = (Array.isArray(data.hotels) ? data.hotels : []).slice(0, 6).map((hotel) => ({
    title: hotel.name || 'Hotel',
    detail: [data.priced ? money(hotel.price?.total, hotel.price?.currency) : '', hotel.address].filter(Boolean).join(' · '),
    url: APP + '/#travel'
  }));
  return result('hotels', location.label || destination, items,
    items.length ? (data.testMode ? 'These are sandbox rates.' : data.priced ? 'Hotel results from Aiva Search.' : 'I found these hotels. Live room rates are currently unavailable.') : 'Aiva Search returned no hotels.');
}

const externalArgs = {
  'gmail.overview': {}, 'gmail.search': { query: 500 }, 'gmail.archive': { query: 500 }, 'gmail.trash': { query: 500 },
  'gmail.label': { query: 500, label: 100 }, 'gmail.send': { to: 254, subject: 160, body: 4000 },
  'gmail.draft': { to: 254, subject: 160, body: 4000 }, 'gmail.reply': { query: 500, body: 4000 }, 'gmail.newlabel': { label: 100 },
  'gmail.read': { query: 500 }, 'gmail.markread': { query: 500 }, 'gmail.markunread': { query: 500 },
  'gmail.star': { query: 500 }, 'gmail.unstar': { query: 500 }, 'gmail.restore': { query: 500 },
  'youtube.search': { query: 150 }, 'youtube.channels': {},
  'facebook.pages': {}, 'facebook.posts': { pageId: 32 }
};

export async function assistantAction(messages, { env, lang, surface, voice, onClassify, fetcher = fetch }) {
  const input = messages.at(-1).content;
  const known = identityReply(input, voice);
  if (known) return response(known);
  const localPlan = command(input) || gmailCommand(messages) || (surface === 'app' ? adsCommand(input) : null);
  const plan = localPlan || await classify(input, env, lang, onClassify, voice);
  if (!plan || typeof plan !== 'object') return null;
  try {
    if (plan.kind === 'navigate' && Object.hasOwn(TARGETS, plan.target)) {
      const path = TARGETS[plan.target][0];
      const target = surface === 'app' && SECTION_IDS.has(plan.target) ? plan.target
        : surface === 'app' && path.startsWith('/') ? SITE + path : path;
      return response('', { action: { type: 'navigate', target } });
    }
    if (plan.kind === 'ads') return response('', { action: { type: 'ads', lang: plan.lang } });
    if (plan.kind === 'diagnose') return response('', { action: { type: 'diagnose' } });
    if (plan.kind === 'connect' && ['gmail', 'youtube', 'facebook'].includes(plan.provider)) {
      return response('', { action: { type: 'connect', provider: plan.provider, intent: localPlan?.intent } });
    }
    if (plan.kind === 'external' && Object.hasOwn(externalArgs, plan.action)) {
      if (!localPlan && !['gmail.search', 'youtube.search', 'youtube.channels', 'facebook.pages', 'facebook.posts'].includes(plan.action)) return null;
      const spec = Object.entries(externalArgs[plan.action]).filter(([key]) => key !== 'pageId' || plan.args?.pageId);
      const args = Object.fromEntries(spec.map(([key, max]) => [key, bounded(plan.args?.[key], max)]));
      if (Object.values(args).some((value) => !value)) return response('The request needs a more specific search or the full message details.');
      if (localPlan?.args?.limit && /^gmail\.(?:trash|archive)$/.test(plan.action)) args.limit = localPlan.args.limit;
      return response('', { action: { type: 'external', action: plan.action, args } });
    }
    if (plan.kind === 'translate') {
      const text = bounded(plan.text, 2000);
      const target = languageCodes.get(normalize(bounded(plan.target, 50)));
      if (!text || !target) return response('Tell me what to translate and the target language.');
      const data = await loadJson('/api/hub-translate', APP, fetcher, null, { text, target, source: 'auto' });
      return response(typeof data.translation === 'string' ? data.translation : data.error || 'Translation is temporarily unavailable.');
    }
    if (plan.kind === 'flights' || plan.kind === 'hotels') return await travel(plan, fetcher);
    if (plan.kind === 'shop') {
      const query = bounded(plan.query, 120);
      if (!query) return response('What product should I look for in the Aiva shop?');
      const data = await loadJson('/data/aiva-products.json', SITE, fetcher);
      if (data.error || !Array.isArray(data.products)) return response('The Aiva shop catalogue is temporarily unavailable.');
      const words = normalize(query).split(/\s+/);
      const items = data.products.filter((product) => product && !product.hidden && product.available !== false && typeof product.name === 'string'
        && words.every((word) => normalize([product.name, product.category, product.description].join(' ')).includes(word)))
        .slice(0, 8).map((product) => ({
          title: product.name, detail: [money(product.pricePence / 100, data.currency || 'GBP'), product.category].filter(Boolean).join(' · '),
          url: SITE + '/shop.html'
        }));
      return result('shop', 'Aiva shop', items, items.length ? 'Results from the Aiva catalogue.' : 'No matching public listings. You can send a sourcing enquiry to Aiva.');
    }
  } catch { return response('The connected service did not respond. Please try again.'); }
  return null;
}
