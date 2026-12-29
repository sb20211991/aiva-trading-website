/* Aiva AI — built-in answers for aivatrading.uk when no AI provider can reply.
   Cloudflare Workers AI stops answering for the whole account once its daily allowance is used up (it resets at
   00:00 UTC), and any AI service can have an outage. Instead of showing "Offline", the assistant then answers
   from these facts, which are taken from the published website, plus the live catalogue section of the knowledge.
   Keep these in step with the website text; never add prices, stock or promises that the website does not state. */

import { kurdishIn, soraniFallback } from './kurdish.js';

const SORANI_LINKS = [['/#products', 'بەرهەمەکان'], ['/shop.html', 'فرۆشگا'], ['/#enquiry', 'داواکردنی نرخ و پرسیاری بازرگانی'], ['/#suppliers', 'بۆ دابینکەران و بەرهەمهێنەران'], ['/pay', 'پارەدان'], ['/company.html', 'دەربارەی کۆمپانیا'], ['/privacy.html', 'پاراستنی زانیاری']];
export const QUICK_NOTE = '_Quick-answer mode: our AI service is busy, so this is a standard answer from our website. For anything else, our team will reply by email._';
export const DAILY_LIMIT_NOTE = '_Quick-answer mode: Aiva’s free daily AI allowance has been reached and resets at 00:00 UTC. Gmail, YouTube, and website tools still work normally._';

const CONTACT = 'You can reach the Aiva Trading team by email at [chia@aivatrading.uk](mailto:chia@aivatrading.uk), by phone on [+44 7833 013040](tel:+447833013040), or on WhatsApp at the same number. You can also prepare a request with the [sourcing brief planner](/#enquiry).';

const TOPICS = [
  {
    id: 'contact',
    re: /\b(contact|email|e-mail|phone|call|whatsapp|speak|talk|human|person|team|support|reach|address|located|location|office)\b/i,
    answer: () => `${CONTACT}\n\nOur registered office is 153 Whitehill Road, Gravesend, DA12 5LS, United Kingdom.`
  },
  {
    id: 'supplier',
    re: /\b(manufactur\w*|supplier|factory|wholesal\w*|distributor|partner\w*|sell to you|offer my|my products?|oem|odm)\b/i,
    answer: () => [
      'We welcome supplier offers from manufacturers, wholesalers and distributors across our sourcing ranges.',
      '',
      'Please use the [supplier offer form](/#suppliers) and include:',
      '- Company name and factory or distributor location',
      '- Product model, specifications and available documentation (for example CE/UKCA declarations and test reports)',
      '- Minimum order quantity, unit price, currency and trade terms',
      '- Sample availability, lead time and guarantee terms',
      '',
      'If the offer fits, the next conversation covers samples, documentation and delivery terms before any order is agreed. You can also email [chia@aivatrading.uk](mailto:chia@aivatrading.uk?subject=Supplier%20introduction).'
    ].join('\n')
  },
  {
    id: 'returns',
    re: /\b(return|refund|cancel\w*|exchange|faulty|broken|damaged|warranty|guarantee|deliver\w*|shipping|ship|postage|courier|dispatch)\b/i,
    answer: (k) => {
      const lines = [];
      if (k.delivery) lines.push(`**Delivery:** ${k.delivery}`);
      if (k.returns) lines.push(`**Returns:** ${k.returns}`);
      if (!lines.length) lines.push('Delivery cost and timescale are shown at checkout and confirmed by email.');
      lines.push('', 'For a specific order, please email [chia@aivatrading.uk](mailto:chia@aivatrading.uk) with your order reference. For sourcing orders, delivery and warranty terms are agreed in writing before you order.');
      return lines.join('\n');
    }
  },
  {
    id: 'pay',
    re: /\b(pay|payment|paying|card|invoice|qr|aiva pay|checkout|apple pay|google pay|paypal|klarna|clearpay|bank transfer)\b/i,
    answer: () => 'You can pay an agreed amount, order or invoice securely with [Aiva Pay](/pay), using any payment method shown there as active. Online shop orders are paid at checkout on the [Shop](/shop.html) page.\n\nPlease never share card or bank details in this chat. Our team will never ask for them here.'
  },
  {
    id: 'products',
    re: /\b(product|products|sell|selling|offer|range|ranges|catalogue|catalog|stock|price|prices|cost|buy|order|shop|sample|samples|camera|cctv|smart home|security|power|solar|battery|electronic\w*|car|cars|vehicle\w*|scooter\w*|part|parts|laptop\w*|computer\w*|barber|beauty|kettle|home)\b/i,
    answer: (k) => [
      'Aiva Trading sources products from China for UK buyers, with a focus on smart home, security and energy products. Our nine ranges are:',
      '- [Smart home & security](/smart-home.html)',
      '- [Energy & portable power](/portable-power.html)',
      '- [Consumer electronics](/electronics.html)',
      '- [Cars & vehicles](/vehicles.html)',
      '- [Scooters & mobility](/scooters.html)',
      '- [Parts & accessories](/parts.html)',
      '- [Laptops & computing](/computing.html)',
      '- [Barber & beauty](/barber-beauty.html)',
      '- [Home essentials](/home-essentials.html)',
      '',
      'Prices, availability and timing are confirmed individually in writing for each enquiry.' +
        (k.shopLine ? ` ${k.shopLine}` : ' Items available to buy online are on the [Shop](/shop.html) page.'),
      'To get a quotation, use the [sourcing brief planner](/#enquiry).'
    ].join('\n')
  },
  {
    id: 'enquiry',
    re: /\b(enquir\w*|inquir\w*|quote|quotation|brief|source|sourcing|request|start|how (do|can) i)\b/i,
    answer: () => [
      'To start a sourcing enquiry:',
      '1. Open the [sourcing brief planner](/#enquiry).',
      '2. Add your contact details, the product category and the product you need.',
      '3. Add your estimated quantity and delivery country, plus any specifications, budget or timing.',
      '4. Review your brief and send it to us by email or WhatsApp.',
      '',
      'We then discuss suitability, samples and a quotation with you directly. Nothing is ordered until the terms are confirmed in writing. The [buying guide](/buying-guide.html) explains what to check before you commit.'
    ].join('\n')
  },
  {
    id: 'company',
    re: /\b(who are you|about|company|aiva trading|registered|registration|director|legit\w*|trust\w*|real|companies house|what (do|does) (you|aiva))\b/i,
    answer: () => 'Aiva Trading Limited is a UK trading business (Company No. [17485509](https://find-and-update.company-information.service.gov.uk/company/17485509), registered in England & Wales) that develops product sourcing opportunities between China and the United Kingdom. The owner and director is Chia Faruq Sabir. We work with retail and trade buyers, and with manufacturers and suppliers.\n\nMore on the [Company profile](/company.html) page.'
  },
  {
    id: 'privacy',
    re: /\b(privacy|data|gdpr|personal information|cookies?)\b/i,
    answer: () => 'You can read how we handle enquiry, order and website information on our [Privacy information](/privacy.html) page.'
  },
  {
    id: 'weather',
    re: /\b(weather|forecast|temperature|rain)\b/i,
    answer: () => 'You can check live weather on the [Aiva Weather](/weather.html) page.'
  },
  {
    id: 'app',
    re: /\b(app|pocket hub|super app|translate|translation|maps?|esim|flight|hotel)\b/i,
    answer: () => 'Flights, hotels, translation, maps, eSIMs and more are in the separate Aiva app at [app.aivatrading.uk](https://app.aivatrading.uk), which has its own assistant.'
  },
  {
    id: 'hello',
    re: /^\s*(hi|hello|hey|good (morning|afternoon|evening)|salam|hola|bonjour|ciao|thanks?|thank you)\b/i,
    answer: () => 'Hello! I can help with our product ranges, sourcing enquiries, delivery and returns, payments, and supplier partnerships. What would you like to know?'
  }
];

/** Pulls the live delivery, returns and shop lines out of the knowledge text built by loadKnowledge(). */
export function knowledgeFacts(knowledge) {
  const text = String(knowledge || '');
  const pick = (re) => (text.match(re) || [])[1]?.trim() || '';
  const listed = /Products currently listed for online purchase \((\d+)\)/.exec(text);
  return {
    delivery: pick(/Delivery \(summary[^)]*\): ([^\n]+)/),
    returns: pick(/Returns \(summary\): ([^\n]+)/),
    shopLine: listed ? `${listed[1]} item(s) are currently available to buy online on the [Shop](/shop.html) page.` : ''
  };
}

/** Best built-in answer for the customer's latest message (English or Sorani; the AI replies in other languages when available). */
export function fallbackReply(messages, knowledge = '', reason = '') {
  const note = reason === 'daily-limit' ? DAILY_LIMIT_NOTE : QUICK_NOTE;
  const last = [...(messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
  const facts = knowledgeFacts(knowledge);
  if (kurdishIn(last) === 'ckb') return soraniFallback(SORANI_LINKS, reason, /\b(\d{4}[ -]?){3}\d{4}\b|\bcvv\b|\bpin\b|password/i.test(last));
  if (/\b(\d{4}[ -]?){3}\d{4}\b|\bcvv\b|\bpin\b|password/i.test(last)) {
    return `${note}\n\nPlease don't share card numbers, PINs, passwords or bank details in this chat. Our team will never ask for them here.\n\n${CONTACT}`;
  }
  const hits = TOPICS.filter((t) => t.re.test(last)).slice(0, 2);
  const body = hits.length
    ? hits.map((t) => t.answer(facts)).join('\n\n')
    : `I can help with our [product ranges](/#products), [sourcing enquiries](/#enquiry), delivery and returns, [payments](/pay), and [supplier partnerships](/#suppliers).\n\n${CONTACT}`;
  const contactTail = hits.some((t) => t.id === 'contact') ? '' : '\n\nNeed more help? Email [chia@aivatrading.uk](mailto:chia@aivatrading.uk).';
  return `${note}\n\n${body}${contactTail}`;
}

/** Splits a reply into small chunks so it streams like an AI reply. */
export function chunks(text, size = 40) {
  const out = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}
