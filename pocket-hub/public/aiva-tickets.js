/* First-party journey searches and optional, explicitly labelled seller handoffs.
   Never turn an address, an unsupported route or a timetable URL into a booking link. */
(() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const link = (href, text, ad = false) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer${ad ? ' sponsored' : ''}">${esc(text)} <span aria-hidden="true">↗</span></a>`;
  const clean = text => text.trim().toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ');
  const trains = ['gravesend', 'manchester', 'edinburgh', 'birmingham', 'paris', 'amsterdam', 'brussels'];
  function trainLinks(from, to) {
    const [a, b] = [from, to].map(s => clean(s).replace(/ (railway )?station$/, '').replace(/^london st pancras( intl)?$/, 'london st pancras international'));
    const london = (a, b) => (a === 'london' && trains.includes(b)) || (a === 'london st pancras international' && b === 'gravesend');
    const route = london(a, b) || london(b, a);
    const path = route ? 'train-times/' + [a, b].map(s => s.replaceAll(' ', '-')).join('-to-') : '';
    return `<strong>Train tickets</strong>
      <div class="tk-actions">${link('https://www.thetrainline.com/' + path, route ? 'View route on Trainline' : 'Search Trainline')}
      ${link('https://www.raileurope.com/en-gb', 'Rail Europe') }${link('https://www.nationalrail.co.uk/', 'National Rail')}</div>
      <p>Opens a new tab. Confirm your stations, dates, passengers, railcards and return or flexible tickets with the seller.</p>`;
  }

  // Official worldwide tram and metro operator ticket links. Only match unambiguous network names or cities; leave the city picker available at all times.
  const trams = [
    ['Amsterdam', 'GVB', /\b(amsterdam|gvb)\b/, 'https://gvb.nl/en/travel-products/travel-occasionally'],
    ['Athens', 'OASA', /\b(athens|oasa|stasy)\b/, 'https://www.oasa.gr/en/tickets/'],
    ['Barcelona', 'TMB', /\b(barcelona|tmb|trambaix|trambesos)\b/, 'https://www.tmb.cat/en/barcelona-fares-metro-bus'],
    ['Berlin', 'BVG', /\b(berlin|bvg)\b/, 'https://www.bvg.de/en/tourists/tickets'],
    ['Birmingham', 'West Midlands Metro', /\b(birmingham|wolverhampton|west midlands metro)\b/, 'https://www.westmidlandsmetro.com/tickets/'],
    ['Blackpool', 'Blackpool Transport', /\b(blackpool|fleetwood)\b/, 'https://www.blackpooltransport.com/ways-to-pay'],
    ['Brussels', 'STIB-MIVB', /\b(brussels|bruxelles|brussel|stib|mivb)\b/, 'https://www.stib-mivb.be/buy/tickets'],
    ['Budapest', 'BKK', /\b(budapest|bkk)\b/, 'https://bkk.hu/en/tickets-and-passes/'],
    ['Dubai', 'RTA', /\b(dubai|rta)\b/, 'https://www.rta.ae/wps/portal/rta/ae/public-transport/nol/choose-nol'],
    ['Dublin', 'Luas', /\b(dublin|luas)\b/, 'https://www.luas.ie/single-and-return-tickets'],
    ['Edinburgh', 'Edinburgh Trams', /\bedinburgh\b/, 'https://tickets.edinburghtrams.com/tickets'],
    ['Frankfurt', 'RMV', /\b(frankfurt|rmv|vgf)\b/, 'https://www.rmv.de/c/en/tickets'],
    ['Geneva', 'TPG', /\b(geneva|geneve|tpg)\b/, 'https://www.tpg.ch/en/fares'],
    ['Gothenburg', 'Västtrafik', /\b(gothenburg|goteborg|vasttrafik)\b/, 'https://www.vasttrafik.se/en/tickets/'],
    ['Helsinki', 'HSL', /\b(helsinki|hsl|espoo|vantaa)\b/, 'https://www.hsl.fi/en/tickets-and-fares'],
    ['Hong Kong', 'MTR & HK Tramways', /\b(hong kong|mtr|hk tramways)\b/, 'https://www.mtr.com.hk/en/customer/tickets/'],
    ['Istanbul', 'Metro Istanbul', /\b(istanbul|iett|metro istanbul)\b/, 'https://www.metro.istanbul/en/'],
    ['Lisbon', 'Carris & Metro Lisboa', /\b(lisbon|lisboa|carris|metropolitano de lisboa)\b/, 'https://www.metrolisboa.pt/en/buy/'],
    ['London', 'TfL', /\b(london|tfl|croydon|wimbledon|tramlink|london underground)\b/, 'https://tfl.gov.uk/how-to-pay/check-travel-costs/bus-and-tram-fares?intcmp=79996', 'https://tfl.gov.uk/fares/'],
    ['Lyon', 'TCL', /\b(lyon|tcl|sytral)\b/, 'https://www.tcl.fr/en/fares'],
    ['Madrid', 'Metro de Madrid', /\b(madrid|metro de madrid|metro ligero)\b/, 'https://www.metromadrid.es/en/travel-in-the-metro/fares-and-tickets'],
    ['Manchester', 'Bee Network', /\b(manchester|salford|tfgm|bee network|metrolink|altrincham|rochdale)\b/, 'https://tfgm.com/tickets-and-passes/find-a-ticket'],
    ['Marseille', 'RTM', /\b(marseille|rtm)\b/, 'https://www.rtm.fr/en/fares'],
    ['Melbourne', 'PTV & Yarra Trams', /\b(melbourne|yarra trams|ptv|myki)\b/, 'https://www.ptv.vic.gov.au/tickets/'],
    ['Milan', 'ATM', /\b(milan|milano|atm milano)\b/, 'https://www.atm.it/en/ViaggiaConNoi/Biglietti/Pages/Tipologie.aspx'],
    ['Munich', 'MVV', /\b(munich|munchen|mvv|mvg)\b/, 'https://www.mvv-muenchen.de/en/tickets-and-fares/index.html'],
    ['New York', 'MTA', /\b(new york|nyc|mta|manhattan|brooklyn)\b/, 'https://new.mta.info/fares'],
    ['Nottingham', 'Nottingham Express Transit', /\b(nottingham|nottingham express transit)\b/, 'https://www.thetram.net/how-to-buy-tickets'],
    ['Oslo', 'Ruter', /\b(oslo|ruter|sporveien)\b/, 'https://ruter.no/en/buying-tickets/tickets-and-fares/'],
    ['Paris', 'RATP', /\b(paris|ratp|ile-de-france mobilites)\b/, 'https://www.ratp.fr/en/titres-et-tarifs/ticket-bus-tram', 'https://www.ratp.fr/en/titres-et-tarifs'],
    ['Prague', 'DPP', /\b(prague|praha|dpp|pid)\b/, 'https://www.dpp.cz/en/fares/fare-pricelist'],
    ['Rome', 'ATAC', /\b(rome|roma|atac)\b/, 'https://www.atac.roma.it/en/tickets-and-passes'],
    ['Rotterdam', 'RET', /\b(rotterdam|ret)\b/, 'https://www.ret.nl/en/home/travel-products.html'],
    ['San Francisco (BART)', 'BART', /\bbart\b/, 'https://www.bart.gov/tickets'],
    ['San Francisco (Muni)', 'SFMTA Muni', /\b(san francisco|sfmta|muni)\b/, 'https://www.sfmta.com/fares'],
    ['Seoul', 'Seoul Metro', /\b(seoul|seoul metro|korail)\b/, 'https://www.seoulmetro.co.kr/en/index.do'],
    ['Sheffield', 'Supertram', /\b(sheffield|supertram|rotherham)\b/, 'https://www.travelsouthyorkshire.com/en-GB/supertram/tickets-fares'],
    ['Singapore', 'SimplyGo', /\b(singapore|smrt|sbs transit|simplygo)\b/, 'https://www.lta.gov.sg/content/ltagov/en/getting_around/public_transport/fares_and_payment.html'],
    ['Stockholm', 'SL', /\b(stockholm|sl)\b/, 'https://sl.se/en/in-english/fares--tickets/'],
    ['Sydney', 'Transport for NSW', /\b(sydney|nsw|opal|sydney light rail|sydney metro)\b/, 'https://transportnsw.info/tickets-opal'],
    ['The Hague', 'HTM', /\b(the hague|den haag|htm)\b/, 'https://www.htm.nl/en/tickets'],
    ['Tokyo', 'Tokyo Metro', /\b(tokyo|tokyo metro|toei|suica|pasmo)\b/, 'https://www.tokyometro.jp/en/ticket/index.html'],
    ['Toronto', 'TTC', /\b(toronto|ttc)\b/, 'https://www.ttc.ca/Fares-and-passes'],
    ['Vienna', 'Wiener Linien', /\b(vienna|wien|wiener linien)\b/, 'https://www.wienerlinien.at/web/wl-en/tickets'],
    ['Warsaw', 'WTP', /\b(warsaw|warszawa|wtp|ztm)\b/, 'https://www.wtp.waw.pl/en/ticket-tariff/'],
    ['Zurich', 'VBZ / ZVV', /\b(zurich|zuerich|vbz|zvv)\b/, 'https://www.zvv.ch/zvv/en/travelcards-and-tickets/tickets.html']
  ];
  function railPanel(panel, mode, from, to, legs = [], city = '') {
    panel.classList.add('tk-provider');
    if (mode === 'train') {
      panel.innerHTML = trainLinks(from, to);
      return;
    }
    const description = clean(legs.map(l => [l.operator, l.from, l.to].join(' ')).join(' ') + ' ' + from + ' ' + to);
    const matches = trams.filter(t => t[2].test(description));
    const heading = mode === 'metro' ? 'Metro tickets' : mode === 'urban' ? 'Tram & metro tickets' : 'Tram tickets';
    panel.innerHTML = `<strong>${heading}</strong>
      <div class="tk-actions"><label>Network<select data-tram-city><option value="">Choose a city</option>
        ${trams.map(([name, operator]) => `<option value="${name}">${name} · ${operator}</option>`).join('')}
      </select></label><span data-tram-link></span></div>
      <p>Choose a network for official fares, passes and ways to pay in a new tab. For other cities, check the operator shown in your journey.</p>`;
    const select = panel.querySelector('select');
    select.value = city || (matches.length === 1 ? matches[0][0] : '');
    const update = () => {
      const chosen = trams.find(([name]) => name === select.value);
      const href = chosen ? ((mode === 'metro' || mode === 'urban') && chosen[4] ? chosen[4] : chosen[3]) : '';
      panel.querySelector('[data-tram-link]').innerHTML = chosen ? link(href, chosen[1] + ' tickets') : '';
    };
    select.onchange = update;
    update();
  }

  /* Use original indices for checkout, even after sorting. Timetables may include
     journeys without quotes. Never compare currencies, or label a lone quote cheapest. */
  function results(container, rows, render) {
    const operators = [...new Set(rows.flatMap(r => r.operators).filter(Boolean))].sort();
    const refundable = rows.some(r => r.fare?.refundable);
    const currencies = [...new Set(rows.map(r => r.fare?.currency).filter(Boolean))].sort();
    const priced = rows.filter(r => r.fare);
    const comparable = currencies.length === 1 && priced.length >= 2;
    container.innerHTML = `<div class="tk-filters">
      <label>Sort by<select name="sort"><option value="time">Earliest</option><option value="fast">Fastest</option>
        ${priced.length >= 2 ? '<option value="price">Lowest price</option>' : ''}</select></label>
      <label>Departure<select name="window"><option value="">Any time</option><option value="0">00–06</option><option value="1">06–12</option><option value="2">12–18</option><option value="3">18–24</option></select></label>
      ${operators.length > 1 ? `<label>Operator<select name="operator"><option value="">All operators</option>${operators.map(n => `<option>${esc(n)}</option>`).join('')}</select></label>` : ''}
      ${currencies.length > 1 ? `<label>Currency<select name="currency"><option value="">All currencies</option>${currencies.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>` : ''}
      ${priced.length ? `<label>Max price ${currencies.length === 1 ? esc(currencies[0]) : ''}<input name="budget" type="number" min="0" step="any" inputmode="decimal" placeholder="Any"></label>` : ''}
      ${rows.some(r => !r.direct) ? '<label class="tk-check"><input name="direct" type="checkbox">Direct only</label>' : ''}
      ${refundable ? '<label class="tk-check"><input name="refund" type="checkbox">Refundable</label>' : ''}
      <button type="button" data-reset>Reset</button>
    </div><div data-summary role="status"></div><div data-list></div>`;
    const filters = container.querySelector('.tk-filters');
    const control = name => filters.querySelector('[name="' + name + '"]');
    const value = name => control(name)?.value || '';
    const sort = control('sort'), budget = control('budget');
    function update() {
      const same = currencies.length === 1 || !!value('currency');
      const option = sort.querySelector('[value="price"]');
      if (option) option.disabled = !same;
      if (!same && sort.value === 'price') sort.value = 'time';
      if (budget) budget.disabled = !same;
      const selected = rows.filter(row =>
        (!value('operator') || row.operators.includes(value('operator'))) &&
        (!value('currency') || row.fare?.currency === value('currency')) &&
        (!same || !value('budget') || row.fare?.amount <= Number(value('budget'))) &&
        (!control('direct')?.checked || row.direct) &&
        (!control('refund')?.checked || row.fare?.refundable) &&
        (!value('window') || Math.floor(Number(row.clock?.slice(0, 2)) / 6) === Number(value('window'))));
      const amount = row => row.fare?.amount ?? Infinity;
      const quoted = selected.filter(row => row.fare);
      const low = same && quoted.length >= 2 ? Math.min(...quoted.map(amount)) : null;
      selected.sort((a, b) => (sort.value === 'fast' ? a.minutes - b.minutes : sort.value === 'price' ? amount(a) - amount(b) : 0) || a.time - b.time);
      container.querySelector('[data-summary]').textContent = (selected.length ? selected.length + ' of ' + rows.length + ' shown' : 'No matches. Try resetting the filters.') +
        (currencies.length > 1 && !same ? ' · Choose one currency to compare prices.' : low != null ? ' · Lowest price among ' + quoted.length + ' priced results' : '');
      container.querySelector('[data-list]').innerHTML = selected.map(r => render(r.index, low != null && amount(r) === low)).join('');
    }
    filters.oninput = update;
    filters.querySelector('[data-reset]').onclick = () => {
      filters.querySelectorAll('select').forEach(s => { s.selectedIndex = 0; });
      filters.querySelectorAll('input').forEach(i => { if (i.type === 'checkbox') i.checked = false; else i.value = ''; });
      update();
    };
    if (comparable) sort.value = 'price';
    update();
  }

  window.AivaTickets = { esc, link, railPanel, results };
})();
