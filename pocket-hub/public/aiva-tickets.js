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

  // Only match unambiguous network names or cities. Leave the city picker available at all times.
  const trams = [
    ['Amsterdam', 'GVB', /\b(amsterdam|gvb)\b/, 'https://gvb.nl/en/travel-products/travel-occasionally'],
    ['Berlin', 'BVG', /\b(berlin|bvg)\b/, 'https://www.bvg.de/en/tourists/tickets'],
    ['Birmingham', 'West Midlands Metro', /\b(birmingham|wolverhampton|west midlands metro)\b/, 'https://www.westmidlandsmetro.com/tickets/'],
    ['Blackpool', 'Blackpool Transport', /\b(blackpool|fleetwood)\b/, 'https://www.blackpooltransport.com/ways-to-pay'],
    ['Dublin', 'Luas', /\b(dublin|luas)\b/, 'https://www.luas.ie/single-and-return-tickets'],
    ['Edinburgh', 'Edinburgh Trams', /\bedinburgh\b/, 'https://tickets.edinburghtrams.com/tickets'],
    ['London', 'TfL', /\b(london|tfl|croydon|wimbledon|tramlink)\b/, 'https://tfl.gov.uk/how-to-pay/check-travel-costs/bus-and-tram-fares?intcmp=79996'],
    ['Manchester', 'Bee Network', /\b(manchester|salford|tfgm|bee network|altrincham|rochdale)\b/, 'https://tfgm.com/tickets-and-passes/find-a-ticket'],
    ['Nottingham', 'Nottingham Express Transit', /\b(nottingham|nottingham express transit)\b/, 'https://www.thetram.net/how-to-buy-tickets'],
    ['Paris', 'RATP', /\b(paris|ratp)\b/, 'https://www.ratp.fr/en/titres-et-tarifs/ticket-bus-tram'],
    ['Sheffield', 'Supertram', /\b(sheffield|supertram|rotherham)\b/, 'https://www.travelsouthyorkshire.com/en-GB/supertram/tickets-fares']
  ];
  function railPanel(panel, mode, from, to, legs = [], city = '') {
    panel.classList.add('tk-provider');
    if (mode === 'metro') {
      panel.innerHTML = '<strong>Metro fares</strong><p>Check tickets with the metro operator listed for your journey.</p>';
      return;
    }
    if (mode === 'train') {
      panel.innerHTML = trainLinks(from, to);
      return;
    }
    const description = clean(legs.map(l => [l.operator, l.from, l.to].join(' ')).join(' ') + ' ' + from + ' ' + to);
    const matches = trams.filter(t => t[2].test(description));
    panel.innerHTML = `<strong>Tram tickets</strong>
      <div class="tk-actions"><label>Network<select data-tram-city><option value="">Choose a city</option>
        ${trams.map(([name, operator]) => `<option value="${name}">${name} · ${operator}</option>`).join('')}
      </select></label><span data-tram-link></span></div>
      <p>Choose a network for official fares, passes and ways to pay in a new tab. For other cities, check the operator shown in your journey.</p>`;
    const select = panel.querySelector('select');
    select.value = city || (matches.length === 1 ? matches[0][0] : '');
    const update = () => {
      const chosen = trams.find(([name]) => name === select.value);
      panel.querySelector('[data-tram-link]').innerHTML = chosen ? link(chosen[3], chosen[1] + ' tickets') : '';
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
