/* Aiva Holidays: package holidays worldwide, from cheap sun breaks to 5-star luxury.
   The traveller describes the trip once (where, from which UK airport, when, how long, who, budget and board) and
   Aiva lists trusted UK holiday sellers that fit that budget. Each one opens its own live search in a new tab:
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
  const BOARDS = [['any', 'Any board'], ['ai', 'All inclusive'], ['hb', 'Half board'], ['bb', 'Bed & breakfast'],
    ['sc', 'Self catering'], ['ro', 'Room only']];
  const TIERS = {
    cheap: { label: 'Cheapest', hint: 'Deals and 2–3★ hotels', sellers: ['expedia', 'jet2', 'easyjet', 'lastminute', 'tripcom'] },
    value: { label: 'Great value', hint: '3–4★ hotels', sellers: ['expedia', 'tripcom', 'tui', 'jet2', 'easyjet'] },
    premium: { label: 'Premium', hint: '4–5★ hotels', sellers: ['expedia', 'tui', 'ba', 'tripcom'] },
    luxury: { label: 'Luxury', hint: '5★ and tailor-made', sellers: ['kuoni', 'ba', 'expedia', 'tripcom'] }
  };
  const IDEAS = [
    ['Sun for less', ['Tenerife', 'Benidorm', 'Algarve', 'Antalya', 'Hurghada', 'Majorca', 'Crete', 'Marrakech']],
    ['City breaks', ['Paris', 'Rome', 'Barcelona', 'Prague', 'Istanbul', 'Amsterdam', 'New York', 'Tokyo']],
    ['Long haul and luxury', ['Dubai', 'Maldives', 'Mauritius', 'Bali', 'Thailand', 'Cancun', 'Barbados', 'Orlando']]
  ];
  const PLACES = ['Abu Dhabi', 'Agadir', 'Albania', 'Algarve', 'Amsterdam', 'Antalya', 'Antigua', 'Athens', 'Bali',
    'Bangkok', 'Barbados', 'Barcelona', 'Benidorm', 'Berlin', 'Bodrum', 'Budapest', 'Cancun', 'Cape Town', 'Cape Verde',
    'Corfu', 'Costa Blanca', 'Costa del Sol', 'Costa Rica', 'Crete', 'Cuba', 'Cyprus', 'Dalaman', 'Dominican Republic',
    'Dubai', 'Dubrovnik', 'Florence', 'Fuerteventura', 'Goa', 'Gran Canaria', 'Hurghada', 'Ibiza', 'Istanbul', 'Jamaica',
    'Kenya', 'Kos', 'Krakow', 'Lake Garda', 'Lanzarote', 'Las Vegas', 'Lisbon', 'Los Angeles', 'Madeira', 'Majorca',
    'Malaga', 'Maldives', 'Malta', 'Marrakech', 'Mauritius', 'Menorca', 'Mexico', 'Miami', 'Montenegro', 'Mykonos',
    'New York', 'Orlando', 'Paphos', 'Paris', 'Phuket', 'Porto', 'Prague', 'Ras Al Khaimah', 'Reykjavik', 'Rhodes',
    'Rome', 'Santorini', 'Seville', 'Seychelles', 'Sharm El Sheikh', 'Sicily', 'Singapore', 'Sorrento', 'Split',
    'Sri Lanka', 'St Lucia', 'Sunny Beach', 'Sydney', 'Tenerife', 'Thailand', 'Tokyo', 'Tunisia', 'Venice', 'Vienna',
    'Vietnam', 'Zante', 'Zanzibar'];

  /* Expedia's public package search opens with the trip filled in. It needs children's ages, which this form does
     not ask for, so trips with children (and larger groups or far-off dates) open Expedia's holiday search instead. */
  const EXPEDIA_HOME = 'https://www.expedia.co.uk/Holidays';
  function expediaUrl(t) {
    if (!t.dest || t.kids > 0 || t.adults > 4 || daysAhead(t.date) > 330) return EXPEDIA_HOME;
    const q = [['FromAirport', t.from], ['Destination', t.dest], ['NumRoom', '1'], ['NumAdult', String(t.adults)],
      ['NumChild', '0'], ['paandie', 'true']].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    return `https://www.expedia.co.uk/go/package/search/FlightHotel/${t.date}/${addDays(t.date, t.nights)}/?${q}`;
  }
  const SELLERS = {
    expedia: { name: 'Expedia', tag: 'Worldwide', host: /(^|\.)expedia\.(co\.uk|com)$/,
      about: 'Flight + hotel to destinations worldwide, from budget stays to 5★ resorts.', url: expediaUrl },
    tripcom: { name: 'Trip.com', tag: 'Worldwide', host: /(^|\.)trip\.com$/,
      about: 'Flight + hotel packages worldwide on Trip.com UK.', url: () => 'https://uk.trip.com/packages' },
    jet2: { name: 'Jet2holidays', tag: 'Low cost', host: /(^|\.)jet2holidays\.com$/,
      about: 'Low-cost package holidays from UK airports.',
      url: t => (t.tier === 'cheap' ? 'https://www.jet2holidays.com/cheap-holidays' : 'https://www.jet2holidays.com/') },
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
  @media(max-width:560px){#travel #asHolidays .hol-tiers{grid-template-columns:repeat(2,minmax(0,1fr))}}`;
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
      <label class="hol-wide">Where to?<input id="holDest" list="holPlaces" maxlength="80" placeholder="Anywhere: Tenerife, Dubai, Maldives…" enterkeyhint="search"></label>
      <label>Flying from<select id="holFrom">${options(AIRPORTS, 'LON')}</select></label>
      <label>Departure date<input id="holDate" type="date" min="${today()}" value="${start}"></label>
      <label>Nights<select id="holNights">${options([2, 3, 4, 5, 7, 10, 14, 21].map(n => [String(n), `${n} nights`]), '7')}</select></label>
      <label>Board<select id="holBoard">${options(BOARDS, 'any')}</select></label>
      <label>Adults<select id="holAdults">${numbers(1, 9, 2)}</select></label>
      <label>Children (2–17)<select id="holKids">${numbers(0, 6, 0)}</select></label>
    </div>
    <fieldset class="hol-tiers"><legend>Budget</legend>${Object.entries(TIERS).map(([id, t]) =>
      `<label class="hol-tier"><input type="radio" name="holTier" value="${id}"${id === 'value' ? ' checked' : ''}><span><b>${esc(t.label)}</b><small>${esc(t.hint)}</small></span></label>`).join('')}</fieldset>
    <p class="hol-msg" id="holMsg" role="alert"></p>
    <div class="tk-actions"><button type="submit" class="hol-go">Find holidays</button></div>
    <div class="hol-ideas">${IDEAS.map(([title, list]) => `<h4>${esc(title)}</h4><div class="hol-chips">${list.map(p =>
      `<button type="button" data-hol-idea="${esc(p)}">${esc(p)}</button>`).join('')}</div>`).join('')}</div>
    <datalist id="holPlaces">${PLACES.map(p => `<option value="${esc(p)}"></option>`).join('')}</datalist>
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
      tier: form.querySelector('input[name="holTier"]:checked')?.value || 'value'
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
