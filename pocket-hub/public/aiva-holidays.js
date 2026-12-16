/* Aiva Holidays: package holidays worldwide, from cheap sun breaks to 5-star luxury.
   The traveller describes the trip once (where, from which UK airport, when, how long, who, budget and board) and
   Aiva lists trusted UK holiday sellers that fit that budget. "Where to?" suggests any country, holiday island, coast,
   region or resort, and any city or town in the world, from the first letter (aiva-destinations.js); any other text
   can still be searched as typed. Each seller opens its own live search in a new tab:
   Expedia opens with the trip already filled in (adults-only trips, through its public package search link), the
   others open their holiday search page and the trip can be copied across.
   Aiva never builds, prices or sells a package. Selling flight-inclusive packages itself would make Aiva the package
   organiser under the Package Travel Regulations 2018 and bring it under the CAA's ATOL scheme, and ATOL advertising
   rules require ATOL details beside package prices. So no package price is shown here: each seller shows its own
   live prices, availability and ATOL protection before payment.
   When /api/travel/holiday-options returns a tracked link for a seller (an approved affiliate programme), that
   seller's button uses it, moves to the top, and carries the "Ad" disclosure and a sponsored link. Untracked links
   carry no "Ad" label because Aiva earns nothing from them. */
(() => {
  const card = document.getElementById('asHolidays');
  const body = document.getElementById('asHolidaysBody');
  if (!card || !body) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const link = window.AivaTickets?.link ||
    ((href, text, ad = false) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer${ad ? ' sponsored' : ''}">${esc(text)} <span aria-hidden="true">↗</span></a>`);

  const AIRPORTS = [
    ['LON', 'London (any airport)'], ['LGW', 'London Gatwick'], ['LHR', 'London Heathrow'], ['STN', 'London Stansted'],
    ['LTN', 'London Luton'], ['SEN', 'London Southend'], ['MAN', 'Manchester'], ['BHX', 'Birmingham'], ['BRS', 'Bristol'],
    ['EMA', 'East Midlands'], ['LBA', 'Leeds Bradford'], ['NCL', 'Newcastle'], ['LPL', 'Liverpool'], ['MME', 'Teesside'],
    ['HUY', 'Humberside'], ['NWI', 'Norwich'], ['EXT', 'Exeter'], ['BOH', 'Bournemouth'], ['SOU', 'Southampton'],
    ['NQY', 'Newquay'], ['CWL', 'Cardiff'], ['GLA', 'Glasgow'], ['PIK', 'Glasgow Prestwick'], ['EDI', 'Edinburgh'],
    ['ABZ', 'Aberdeen'], ['INV', 'Inverness'], ['BFS', 'Belfast International'], ['BHD', 'Belfast City']
  ];
  const BOARDS = [['any', 'Any board (compare all)'], ['ai', 'All inclusive (meals & drinks)'], ['fb', 'Full board (all meals)'], ['hb', 'Half board (breakfast & dinner)'], ['bb', 'Bed & breakfast'],
    ['sc', 'Self catering'], ['ro', 'Room only']];
  const TIERS = {
    cheap: { label: 'Cheapest', hint: 'Lowest price first · deals & 2–3★', sellers: ['expedia', 'jet2', 'easyjet', 'lastminute', 'tui', 'tripcom'] },
    value: { label: 'Great value', hint: '3–4★ hotels · low to high', sellers: ['expedia', 'jet2', 'easyjet', 'tui', 'tripcom'] },
    premium: { label: 'Premium', hint: '4–5★ hotels', sellers: ['expedia', 'tui', 'ba', 'tripcom'] },
    luxury: { label: 'Luxury', hint: '5★ and tailor-made', sellers: ['kuoni', 'ba', 'expedia', 'tripcom'] }
  };
  const IDEAS = [
    ['Sun for less', ['Tenerife', 'Benidorm', 'Algarve', 'Antalya', 'Hurghada', 'Majorca', 'Crete', 'Marrakech']],
    ['City breaks', ['Paris', 'Rome', 'Barcelona', 'Prague', 'Istanbul', 'Amsterdam', 'New York', 'Tokyo']],
    ['Long haul and luxury', ['Dubai', 'Maldives', 'Mauritius', 'Bali', 'Thailand', 'Cancun', 'Barbados', 'Orlando']]
  ];

  /* Expedia's public package search opens with the trip filled in. It needs children's ages, which this form does
     not ask for, so trips with children (and larger groups or far-off dates) open Expedia's holiday search instead. */
  const EXPEDIA_HOME = 'https://www.expedia.co.uk/Holidays';
  const EXPEDIA_BOARD = { ai: 'ALL_INCLUSIVE', fb: 'FULL_BOARD', hb: 'HALF_BOARD', bb: 'FREE_BREAKFAST' };
  function expediaUrl(t) {
    if (!t.dest || t.kids > 0 || t.adults > 4 || daysAhead(t.date) > 330) return EXPEDIA_HOME;
    const params = [['FromAirport', t.from], ['Destination', t.dest], ['NumRoom', '1'], ['NumAdult', String(t.adults)],
      ['NumChild', '0'], ['paandie', 'true'], ['sort', 'PRICE_LOW_TO_HIGH']];
    if (EXPEDIA_BOARD[t.board]) params.push(['mealPlan', EXPEDIA_BOARD[t.board]]);
    const q = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    return `https://www.expedia.co.uk/go/package/search/FlightHotel/${t.date}/${addDays(t.date, t.nights)}/?${q}`;
  }
  const SELLERS = {
    expedia: { name: 'Expedia', tag: 'Worldwide', host: /(^|\.)expedia\.(co\.uk|com)$/,
      about: 'Flight + hotel to destinations worldwide, from budget stays to 5★ resorts.', url: expediaUrl },
    tripcom: { name: 'Trip.com', tag: 'Worldwide', host: /(^|\.)trip\.com$/,
      about: 'Flight + hotel packages worldwide on Trip.com UK.', url: () => 'https://uk.trip.com/packages' },
    jet2: { name: 'Jet2holidays', tag: 'Low cost', host: /(^|\.)jet2holidays\.com$/,
      about: 'Low-cost flight + hotel and all-inclusive package holidays from UK airports.',
      url: t => (t.board === 'ai' ? 'https://www.jet2holidays.com/all-inclusive'
        : t.tier === 'cheap' ? 'https://www.jet2holidays.com/cheap-holidays' : 'https://www.jet2holidays.com/') },
    easyjet: { name: 'easyJet holidays', tag: 'Europe & North Africa', host: /(^|\.)easyjet\.com$/,
      about: 'Beach and city holidays across Europe and North Africa.',
      url: t => (t.board === 'ai' ? 'https://www.easyjet.com/en/holidays/deals/all-inclusive-deals' : 'https://www.easyjet.com/en/holidays') },
    lastminute: { name: 'lastminute.com', tag: 'Deals', host: /(^|\.)lastminute\.com$/,
      about: 'Flight + hotel deals and last-minute breaks.',
      url: t => (t.board === 'ai' ? 'https://www.lastminute.com/holidays/all-inclusive-holiday-deals.html' : 'https://www.lastminute.com/holidays') },
    tui: { name: 'TUI', tag: 'Short & long haul', host: /(^|\.)tui\.co\.uk$/,
      about: 'Package holidays and all-inclusive resorts, short and long haul.',
      url: t => (t.board === 'ai' ? 'https://www.tui.co.uk/destinations/inventory/All-Inclusive' : 'https://www.tui.co.uk/') },
    ba: { name: 'British Airways Holidays', tag: 'Premium', host: /(^|\.)britishairways\.com$/,
      about: 'British Airways flights with hand-picked 3★ to 5★ hotels.',
      url: t => (t.tier === 'luxury' ? 'https://www.britishairways.com/content/en/gb/holidays/holiday-types/luxury-holidays'
        : 'https://www.britishairways.com/en-gb/destinations/holiday-types') },
    kuoni: { name: 'Kuoni', tag: 'Luxury', host: /(^|\.)kuoni\.co\.uk$/,
      about: 'Luxury and tailor-made holidays worldwide, planned with travel experts.',
      url: () => 'https://www.kuoni.co.uk/holiday-types/luxury/' }
  };

  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const day = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const today = () => iso(new Date());
  function addDays(s, n) { const d = day(s); d.setDate(d.getDate() + n); return iso(d); }
  function daysAhead(s) { return Math.round((day(s) - day(today())) / 86400000); }
  const nice = s => day(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const options = (list, chosen) => list.map(([v, t]) => `<option value="${esc(v)}"${v === chosen ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const numbers = (from, to, chosen) => options(Array.from({ length: to - from + 1 }, (_, i) => [String(from + i), String(from + i)]), String(chosen));

  /* Tracked links from approved affiliate programmes: on the seller's own site, or an Awin link to it. */
  let tracked = {};
  function trackedLink(key, target) {
    const href = tracked[key];
    if (!href) return '';
    try {
      const u = new URL(href);
      if (u.protocol !== 'https:') return '';
      if (SELLERS[key].host.test(u.hostname)) return u.href;
      if (u.hostname !== 'www.awin1.com' || u.pathname !== '/cread.php') return '';
      if (!u.searchParams.has('ued')) u.searchParams.set('ued', target);
      return u.href;
    } catch { return ''; }
  }

  const CSS = `
  #travel #asHolidays .hol-lead{margin:0 0 4px;color:#3d5a53;font-size:14px;line-height:1.5}
  #travel #asHolidays .hol-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0}
  #travel #asHolidays .hol-grid label{display:grid;gap:5px;font-weight:650;font-size:13px;color:#284943;min-width:0}
  #travel #asHolidays .hol-grid .hol-wide{grid-column:1/-1}
  #travel #asHolidays .hol-tiers{border:0;padding:0;margin:14px 0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;min-width:0}
  #travel #asHolidays .hol-tiers legend{font-weight:650;font-size:13px;color:#284943;margin:0 0 6px;padding:0}
  #travel #asHolidays .hol-tier{display:flex;gap:8px;align-items:flex-start;border:1px solid #c4d6d1;border-radius:12px;padding:10px;cursor:pointer;background:#fff;min-height:46px;min-width:0}
  #travel #asHolidays .hol-tier:has(input:checked){border-color:#164d43;background:#e7f6ef;box-shadow:inset 0 0 0 1px #164d43}
  #travel #asHolidays .hol-tier input[type=radio]{width:18px;height:18px;min-height:0;margin:2px 0 0;padding:0;flex:none;accent-color:#164d43}
  #travel #asHolidays .hol-tier b{display:block;font-size:14px;color:#153d37}
  #travel #asHolidays .hol-tier small{display:block;font-size:12px;color:#50665e;line-height:1.35}
  #travel #asHolidays .hol-ideas h4{margin:12px 0 6px;font-size:13px;color:#284943}
  #travel #asHolidays .hol-chips{display:flex;flex-wrap:wrap;gap:6px}
  #travel #asHolidays .hol-chips button{min-height:36px;padding:6px 12px;border-radius:18px;font-size:13px;background:#f7fbf9}
  #travel #asHolidays button.hol-go{width:100%;background:#164d43;color:#fff;border-color:#164d43;font-size:15px}
  #travel #asHolidays .hol-msg{color:#9a3412;font-size:13px;margin:6px 0}
  #travel #asHolidays .hol-msg:empty{display:none}
  #travel #asHolidays .hol-trip{border-left:3px solid #23715f;background:#edf6f2;padding:10px 12px;border-radius:4px;color:#173e36;font-weight:650;margin:16px 0 6px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
  #travel #asHolidays .hol-trip button{min-height:38px;padding:6px 12px;border-radius:10px;border:1px solid #bdd9cf;background:#fff;color:#164d43;font:650 13px/1.2 system-ui,sans-serif;cursor:pointer}
  #travel #asHolidays .hol-seller-head{display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap}
  #travel #asHolidays .hol-badge{font-size:12px;font-weight:650;padding:3px 9px;border-radius:999px;background:#fff;border:1px solid #cde8db;color:#285749}
  #travel #asHolidays .hol-note{color:#536765;font-size:13px;line-height:1.5;margin:10px 0 0}
  @media(max-width:560px){#travel #asHolidays .hol-tiers{grid-template-columns:repeat(2,minmax(0,1fr))}}
  #travel #asHolidays .hol-where{position:relative;min-width:0;scroll-margin-top:12px}
  #travel #asHolidays .hol-sugg{position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:30;background:#fff;border:1px solid #c4d6d1;border-radius:12px;box-shadow:0 12px 28px #0d2c2633;max-height:min(360px,55vh);overflow-y:auto;overscroll-behavior:contain;padding:4px}
  #travel #asHolidays .hol-sugg[hidden]{display:none}
  #travel #asHolidays .hol-opt{display:flex;align-items:center;gap:10px;min-height:48px;padding:6px 10px;border-radius:9px;cursor:pointer;color:#153d37;-webkit-tap-highlight-color:transparent}
  #travel #asHolidays .hol-opt[aria-selected="true"]{background:#e7f6ef;box-shadow:inset 0 0 0 1px #9fcfbd}
  @media(hover:hover){#travel #asHolidays .hol-opt:hover{background:#f1f8f5}}
  #travel #asHolidays .hol-flag{font-size:21px;line-height:1;flex:none;width:28px;text-align:center}
  #travel #asHolidays .hol-opt-text{display:grid;min-width:0;flex:1;line-height:1.3}
  #travel #asHolidays .hol-opt-text b{font-weight:650;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #travel #asHolidays .hol-opt-text small{font-size:12.5px;color:#50665e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #travel #asHolidays .hol-kind{flex:none;font-size:11.5px;font-weight:650;color:#285749;background:#f1f8f5;border:1px solid #cde8db;border-radius:999px;padding:2px 8px}
  #travel #asHolidays .hol-sugg-msg{margin:0;padding:9px 11px;font-size:13px;color:#536765}
  #travel #asHolidays .hol-sugg-msg:empty{display:none}
  #travel #asHolidays .hol-sugg-src{margin:0;padding:2px 11px 6px;font-size:11px;color:#6b7f7a}`;
  if (!document.getElementById('aiva-holidays-v1')) {
    const style = document.createElement('style');
    style.id = 'aiva-holidays-v1';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const start = addDays(today(), 42);
  body.innerHTML = `<form class="tk-form hol-form" id="holForm" autocomplete="off" novalidate>
    <p class="hol-lead">Choose your trip, then compare trusted UK holiday sellers, from budget breaks to 5★ resorts. Each shows live prices and availability, and you book directly with them.</p>
    <div class="hol-grid">
      <div class="hol-wide hol-where" id="holWhere">
        <label>Where to?<input id="holDest" maxlength="80" placeholder="Any city, town, island or country" enterkeyhint="search"
          role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="holSugg" autocapitalize="words" spellcheck="false"></label>
        <div class="hol-sugg" id="holSuggBox" hidden>
          <div id="holSugg" role="listbox" aria-label="Suggested destinations"></div>
          <p class="hol-sugg-msg" id="holSuggMsg" aria-live="polite"></p>
          <p class="hol-sugg-src">Places: GeoNames · OpenStreetMap contributors</p>
        </div>
      </div>
      <label>Flying from<select id="holFrom">${options(AIRPORTS, 'LON')}</select></label>
      <label>Departure date<input id="holDate" type="date" min="${today()}" value="${start}"></label>
      <label>Nights<select id="holNights">${options([2, 3, 4, 5, 7, 10, 14, 21].map(n => [String(n), `${n} nights`]), '7')}</select></label>
      <label>Board<select id="holBoard">${options(BOARDS, 'any')}</select></label>
      <label>Adults<select id="holAdults">${numbers(1, 9, 2)}</select></label>
      <label>Children (2–17)<select id="holKids">${numbers(0, 6, 0)}</select></label>
    </div>
    <fieldset class="hol-tiers"><legend>Budget</legend>${Object.entries(TIERS).map(([id, t]) =>
      `<label class="hol-tier"><input type="radio" name="holTier" value="${id}"${id === 'cheap' ? ' checked' : ''}><span><b>${esc(t.label)}</b><small>${esc(t.hint)}</small></span></label>`).join('')}</fieldset>
    <p class="hol-msg" id="holMsg" role="alert"></p>
    <div class="tk-actions"><button type="submit" class="hol-go">Find holidays</button></div>
    <div class="hol-ideas">${IDEAS.map(([title, list]) => `<h4>${esc(title)}</h4><div class="hol-chips">${list.map(p =>
      `<button type="button" data-hol-idea="${esc(p)}">${esc(p)}</button>`).join('')}</div>`).join('')}</div>
  </form>
  <div id="holResults" aria-live="polite"></div>`;

  const $ = id => document.getElementById(id);
  const form = $('holForm');
  const results = $('holResults');
  let last = null;

  function trip() {
    return {
      dest: $('holDest').value.trim().replace(/\s+/g, ' ').slice(0, 80),
      from: $('holFrom').value,
      date: $('holDate').value,
      nights: Number($('holNights').value) || 7,
      board: $('holBoard').value,
      adults: Number($('holAdults').value) || 2,
      kids: Number($('holKids').value) || 0,
      tier: form.querySelector('input[name="holTier"]:checked')?.value || 'cheap'
    };
  }

  function describe(t) {
    const airport = (AIRPORTS.find(a => a[0] === t.from) || AIRPORTS[0])[1];
    const who = `${t.adults} adult${t.adults === 1 ? '' : 's'}${t.kids ? `, ${t.kids} child${t.kids === 1 ? '' : 'ren'}` : ''}`;
    const board = t.board === 'any' ? '' : ` · ${(BOARDS.find(b => b[0] === t.board) || BOARDS[0])[1]}`;
    return `${t.dest} · ${t.nights} nights from ${nice(t.date)} · from ${airport} · ${who} · ${TIERS[t.tier].label}${board}`;
  }

  function render(t) {
    const entries = TIERS[t.tier].sellers.map(key => {
      const target = SELLERS[key].url(t);
      return { key, target, paid: trackedLink(key, target) };
    });
    const order = [...entries.filter(e => e.paid), ...entries.filter(e => !e.paid)];
    const rows = order.map(({ key, target, paid }) => {
      const s = SELLERS[key];
      const filled = !paid && key === 'expedia' && target !== EXPEDIA_HOME;
      const label = filled ? `See ${t.dest} holidays on ${s.name}` : `Open ${s.name}`;
      const help = filled ? 'Opens with your trip filled in.'
        : key === 'expedia' && t.kids ? 'Opens Expedia holidays: add your trip and the children’s ages there.'
          : 'Enter your trip on their search, or use Copy trip above.';
      return `<div class="tk-provider hol-seller" data-hol-seller="${key}">
        <div class="hol-seller-head"><strong>${esc(s.name)}</strong><span class="hol-badge">${esc(s.tag)}</span></div>
        <p>${esc(s.about)}</p>
        <div class="tk-actions">${link(paid || target, label, !!paid)}</div>
        <p>${esc(help)}</p>
        ${paid ? '<p class="mini">Ad · Aiva may earn a commission on your booking.</p>' : ''}
      </div>`;
    }).join('');
    results.innerHTML = `<div class="hol-trip"><span id="holTripText">${esc(describe(t))}</span><button type="button" id="holCopy">Copy trip</button></div>
      ${rows}
      <p class="hol-note">Aiva doesn’t sell holidays or show package prices. Each seller shows live prices and availability, takes your booking and payment, and states the ATOL protection for flight-inclusive packages before you pay. Links open in a new tab.</p>`;
  }

  function search(scroll) {
    const t = trip();
    const msg = $('holMsg');
    msg.textContent = '';
    if (!t.dest) { msg.textContent = 'Type where you’d like to go, or tap an idea below.'; $('holDest').focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date) || daysAhead(t.date) < 0) {
      msg.textContent = 'Choose a departure date from today onwards.'; $('holDate').focus(); return;
    }
    last = t;
    render(t);
    if (scroll) results.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  form.addEventListener('submit', e => { e.preventDefault(); search(true); });
  form.addEventListener('click', e => {
    const idea = e.target.closest('[data-hol-idea]')?.dataset.holIdea;
    if (!idea) return;
    $('holDest').value = idea;
    search(true);
  });
  results.addEventListener('click', e => {
    if (!e.target.closest('#holCopy') || !last) return;
    const button = e.target.closest('#holCopy');
    const done = ok => { button.textContent = ok ? 'Copied' : 'Select and copy the trip text'; };
    try { navigator.clipboard.writeText(describe(last)).then(() => done(true), () => done(false)); } catch { done(false); }
  });

  /* "Where to?" suggestions from the first letter: every country, holiday island/coast/region/resort and city or town
     in the world, from aiva-destinations.js (its world list is fetched on first use, smaller towns by the letters
     typed). Villages and resorts it does not know are looked up online after a pause, from three letters on. Any
     text can still be searched as typed: the suggestions only help to find and spell the place. */
  const dest = $('holDest'), wrap = $('holWhere'), box = $('holSuggBox'), list = $('holSugg'), note = $('holSuggMsg');
  let places = null, ready = null, items = [], local = [], active = -1, seq = 0, onlineTimer = 0, revealed = false, chosen = '';
  const loadPlaces = () => (places ||= import('./aiva-destinations.js')
    .then(m => m.loadDestinations().then(world => (ready = { m, world })))
    .catch(err => { places = null; throw err; }));
  const STATES = new Set(['US', 'CA', 'AU']);
  const textKey = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const flagOf = cc => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : '📍');
  const noMatch = q => `No match for “${q}” yet. Keep typing, or tap Find holidays to search it as written.`;

  function setActive(i) {
    active = i;
    list.querySelectorAll('[role="option"]').forEach((o, n) => o.setAttribute('aria-selected', String(n === i)));
    const o = i >= 0 ? $(`holOpt${i}`) : null;
    if (o) { dest.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); }
    else dest.removeAttribute('aria-activedescendant');
  }
  function close() {
    seq++; clearTimeout(onlineTimer); items = []; active = -1;
    box.hidden = true; list.innerHTML = ''; note.textContent = '';
    dest.setAttribute('aria-expanded', 'false'); dest.removeAttribute('aria-activedescendant');
  }
  /* On a phone the keyboard covers the lower half of the screen: bring the box up once so the list has room. */
  function reveal() {
    if (revealed) return;
    revealed = true;
    const view = window.visualViewport?.height || window.innerHeight, top = wrap.getBoundingClientRect().top;
    if (window.matchMedia?.('(max-width: 700px)').matches && (top < 0 || top > view * 0.4)) wrap.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function show(found, message = '') {
    items = found; active = -1;
    list.innerHTML = found.map((r, i) => {
      const sub = r.more ? r.sub : [r.area, r.kind === 'country' ? '' : r.country].filter(Boolean).join(', ');
      const tag = r.more ? '' : r.kind === 'country' ? 'Country' : r.label || '';
      return `<div class="hol-opt" role="option" id="holOpt${i}" data-i="${i}" aria-selected="false"><span class="hol-flag" aria-hidden="true">${esc(r.flag || '📍')}</span>`
        + `<span class="hol-opt-text"><b>${esc(r.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${tag ? `<span class="hol-kind">${esc(tag)}</span>` : ''}</div>`;
    }).join('');
    note.textContent = message;
    box.hidden = !found.length && !message;
    dest.setAttribute('aria-expanded', String(!box.hidden));
    dest.removeAttribute('aria-activedescendant');
    if (!box.hidden) reveal();
  }
  function choose(r, keyboard) {
    if (!r) return;
    if (r.more) { const my = ++seq; show(local, 'Searching all places…'); online(r.q, my, true); return; }
    dest.value = chosen = r.value;
    close();
    $('holMsg').textContent = '';
    if (!keyboard) dest.blur();
    if (last) search(false);
  }

  /* Online lookup for what the world list does not have (small villages and resorts), merged under its results.
     While typing it may only use the search-as-you-type service; if that finds nothing or is down, a last row offers
     "Search all places", which the traveller taps to run one full search (`asked`). */
  const moreRow = q => ({ more: true, q, name: `Search all places for “${q}”`, sub: 'Villages and small resorts, from OpenStreetMap', flag: '🔎' });
  async function online(q, my, asked = false) {
    let data = null;
    try {
      const res = await fetch(`/api/travel/destinations?q=${encodeURIComponent(q)}${asked ? '&search=1' : ''}`);
      data = res.ok ? await res.json() : null;
    } catch { /* offline or blocked: handled below */ }
    if (my !== seq) return;
    if (!Array.isArray(data?.results)) {
      if (!asked) show([...local, moreRow(q)]);
      else show(local, 'Place search is not available right now. You can still tap Find holidays to search it as written.');
      return;
    }
    const seen = new Set(local.map(r => `${textKey(r.name)}|${r.cc}`));
    const more = data.results.filter(r => r && typeof r.name === 'string' && r.name).map(r => {
      const cc = String(r.cc || '').toUpperCase().slice(0, 2), country = r.kind === 'Country' ? '' : String(r.country || '');
      return { name: r.name, cc, country, area: String(r.area || ''), label: String(r.kind || ''), kind: r.kind === 'Country' ? 'country' : 'online',
        flag: flagOf(cc), value: [r.name, STATES.has(cc) ? r.area : '', country].filter(Boolean).join(', ') };
    }).filter(r => !seen.has(`${textKey(r.name)}|${r.cc}`));
    const merged = [...local, ...more].slice(0, 8);
    if (!asked && !more.length && merged.length < 5) show([...merged, moreRow(q)]);
    else show(merged, merged.length ? '' : `Nothing found for “${q}”. You can still tap Find holidays to search it as written.`);
  }

  async function suggest() {
    /* "Paris, France" is matched on "Paris"; the online lookup gets all of it. */
    const raw = dest.value.trim().replace(/\s+/g, ' '), q = raw.split(',')[0].trim() || raw;
    clearTimeout(onlineTimer);
    if (!q) { close(); return; }
    const my = ++seq;
    let offline = false;
    local = [];
    try {
      if (!ready) show([], 'Finding places…');
      const { m, world } = await loadPlaces();
      if (my !== seq) return;
      local = m.searchDestinations(world, q, { limit: 8 });
      show(local);
      /* Smaller towns, from the second letter: only the slice of the alphabet being typed is fetched. */
      if (textKey(q).length > 1) {
        const towns = await m.loadTowns(q).catch(() => []);
        if (my !== seq) return;
        if (towns.length) { local = m.searchDestinations([world, ...towns], q, { limit: 8 }); show(local); }
      }
    } catch {
      if (my !== seq) return;
      offline = true;
    }
    if (textKey(q).replace(/\s/g, '').length >= 3 && local.length < 5) {
      if (!local.length) show([], 'Searching more places…');
      onlineTimer = setTimeout(() => online(raw, my), 400);
    } else if (!local.length) {
      show([], offline ? 'Place suggestions could not load. You can still tap Find holidays to search it as written.' : noMatch(raw));
    }
  }

  dest.addEventListener('input', suggest);
  dest.addEventListener('focus', () => {
    revealed = false;
    loadPlaces().catch(() => {});
    if (dest.value.trim() && dest.value !== chosen && box.hidden) suggest();
  });
  dest.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (box.hidden || !items.length) { if (e.key === 'ArrowDown' && dest.value.trim()) suggest(); return; }
      e.preventDefault();
      setActive(e.key === 'ArrowDown' ? (active + 1) % items.length : (active - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      if (!box.hidden && active >= 0) { e.preventDefault(); choose(items[active], true); } else close();
    } else if (e.key === 'Escape') {
      if (!box.hidden) { e.preventDefault(); close(); }
    } else if (e.key === 'Tab') close();
  });
  /* Mouse: keep the focus in the box while choosing. Touch: a tap on an option chooses it. */
  box.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => { const o = e.target.closest('[data-i]'); if (o) choose(items[Number(o.dataset.i)], false); });
  document.addEventListener('pointerdown', e => { if (!box.hidden && !wrap.contains(e.target)) close(); });

  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), 6000);
  fetch('/api/travel/holiday-options', ctl ? { signal: ctl.signal } : {})
    .then(res => (res.ok ? res.json() : {}))
    .then(config => {
      const links = config && typeof config.links === 'object' && config.links ? config.links : {};
      tracked = Object.fromEntries(Object.keys(SELLERS).filter(k => typeof links[k] === 'string').map(k => [k, links[k]]));
      if (last) render(last);
    })
    .catch(() => { /* No tracked links: every seller still opens its ordinary public search. */ })
    .finally(() => clearTimeout(timer));
})();
