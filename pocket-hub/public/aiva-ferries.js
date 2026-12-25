/* Direct Ferries handles availability, options, payment and fulfilment. The public
   route shortcuts and independent timetable still work without a partner widget.
   Refunds: Direct Ferries took the payment, so only Direct Ferries (or the ferry company, for a direct
   booking) can cancel and refund. The refund card shows the steps and opens Direct Ferries' Manage booking. */
(() => {
  const { esc, link, results } = window.AivaTickets;
  const base = 'https://www.directferries.co.uk/';
  const pairs = [
    ['Dover', 'Calais'], ['Dover', 'Dunkerque'], ['Holyhead', 'Dublin'], ['Newhaven', 'Dieppe'],
    ['Portsmouth', 'Caen'], ['Cairnryan', 'Belfast'], ['Harwich', 'Hook of Holland'],
    ['Plymouth', 'Roscoff'], ['Portsmouth', 'Santander'], ['Fishguard', 'Rosslare'],
    ['Hull', 'Rotterdam'], ['Helsinki', 'Tallinn'], ['Barcelona', 'Palma'],
    ['Piraeus', 'Thira'], ['Tangier Med', 'Algeciras'], ['Naples', 'Capri'], ['Stockholm', 'Helsinki']
  ];
  const ports = [...new Set(pairs.flat())].sort();
  const zones = {
    'Europe/London': 'Dover|Holyhead|Newhaven|Portsmouth|Cairnryan|Belfast|Harwich|Plymouth|Fishguard|Hull',
    'Europe/Paris': 'Calais|Dunkerque|Dieppe|Caen|Roscoff', 'Europe/Dublin': 'Dublin|Rosslare',
    'Europe/Amsterdam': 'Hook of Holland|Rotterdam', 'Europe/Madrid': 'Santander|Barcelona|Palma|Algeciras',
    'Europe/Helsinki': 'Helsinki', 'Europe/Tallinn': 'Tallinn', 'Europe/Athens': 'Piraeus|Thira',
    'Africa/Casablanca': 'Tangier Med', 'Europe/Rome': 'Naples|Capri', 'Europe/Stockholm': 'Stockholm'
  };
  const port = text => {
    const s = text.trim().toLowerCase().replace(/\s+/g, ' ');
    if (s === 'dunkirk') return 'Dunkerque';
    if (['santorini', 'thira (santorini)'].includes(s)) return 'Thira';
    return ports.find(p => p.toLowerCase() === s) || text.trim();
  };
  const routePath = (a, b) => a !== b && pairs.some(pair => pair.includes(a) && pair.includes(b))
    ? [a, b, 'ferry.htm'].join('_').toLowerCase().replaceAll(' ', '_') : '';
  const today = () => new Intl.DateTimeFormat('sv-SE').format(new Date());
  const add = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
  const format = day => new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const $ = id => document.getElementById(id);

  function mount() {
    if (!$('asKind') || $('asFerries')) return;
    const section = document.createElement('section');
    section.id = 'asFerries';
    section.setAttribute('aria-label', 'Ferry tickets');
    section.innerHTML = `<div class="tk-provider" id="ferrySeller"></div>
      <div id="ferryWidget"></div>
      <section class="tk-refund" id="ferryRefund" aria-labelledby="ferryRefundTitle">
        <div class="tk-refund-head"><div><h3 id="ferryRefundTitle">Cancel or refund a ferry ticket</h3>
          <p>Plans changed? Cancel your booking and get your refund online.</p></div>
          <button type="button" class="tk-refund-open" id="ferryRefundOpen" aria-expanded="false" aria-controls="ferryRefundBody">Request a refund</button></div>
        <div class="tk-refund-body" id="ferryRefundBody" hidden>
          <h4>Booked with Direct Ferries</h4>
          <ol><li>Find your booking reference in your Direct Ferries confirmation email. It starts with DFP.</li>
            <li>Open Manage booking and sign in with that reference and the email you booked with.</li>
            <li>Choose Manage my booking, then Cancel booking. Direct Ferries shows the exact refund before you confirm.</li></ol>
          <p>What you get back depends on your ticket type and the ferry company's terms, minus any cancellation fee. Cancelling online costs less than using Direct Ferries' contact form, and Direct Ferries cannot cancel a booking by email.</p>
          <div class="tk-actions">${link(base + 'myaccount.htm', 'Manage booking & refund')}
            ${link('https://help.directferries.com/hc/en-gb/articles/19678471411858-Fees-for-cancelling-your-booking', 'Cancellation fees')}
            <a href="mailto:chia@aivatrading.uk?subject=Ferry%20ticket%20refund">Ask Aiva for help</a></div>
          <h4>Booked directly with a ferry company</h4>
          <p>Cancel through that company's website or app, using the details in your confirmation.</p>
        </div>
      </section>
      <form id="ferryForm" class="tk-form">
        <div class="tk-title"><h3>Find sailing times</h3>
          <select aria-label="Ferry trip type" id="ferryTrip"><option value="single">One way</option><option value="return">Return</option></select></div>
        <div class="tk-ports">
          <label>From<input id="ferryFrom" placeholder="Port or city" autocomplete="off" list="ferryPorts" required maxlength="90"></label>
          <button type="button" id="ferrySwap" aria-label="Swap ports">⇄</button>
          <label>To<input id="ferryTo" placeholder="Port or city" autocomplete="off" list="ferryPorts" required maxlength="90"></label>
          <datalist id="ferryPorts">${ports.map(p => `<option value="${p}"></option>`).join('')}</datalist>
        </div>
        <div class="tk-dates">
          <label>Outbound<input type="date" id="ferryOut" min="${today()}" value="${today()}" required></label>
          <label hidden>Return<input type="date" id="ferryBack" disabled required></label>
          <button type="submit" class="tk-primary">Search ferries</button>
        </div>
        <div class="tk-quick">${pairs.slice(0, 4).map(([a, b], i) => `<button type="button" data-pair="${i}">${a} → ${b}</button>`).join('')}</div>
        <p>Try any port. Open timetables cover some operators only. Check Direct Ferries for further routes, prices and availability.</p>
      </form>
      <div id="ferryMessage" role="status"></div>
      <div id="ferryResults"></div>`;
    $('asKind').after(section);
    const from = $('ferryFrom'), to = $('ferryTo'), trip = $('ferryTrip');
    const out = $('ferryOut'), back = $('ferryBack'), form = $('ferryForm');
    const box = $('ferryResults'), message = $('ferryMessage');
    let config = {}, optionsRequest, controller;
    // Only apply the UK portal's homepage parameters to our fixed route paths.
    function bookingUrl(path) {
      if (!config.affiliate) return base + path;
      const affiliate = new URL(config.affiliate);
      if (!path || affiliate.origin + affiliate.pathname !== base ||
          !affiliate.searchParams.has('dfpid') || !affiliate.searchParams.has('affid') ||
          affiliate.searchParams.get('rurl') !== '') return config.affiliate;
      return base + path + affiliate.search;
    }
    $('ferryRefundOpen').onclick = () => {
      const button = $('ferryRefundOpen'), body = $('ferryRefundBody'), open = body.hidden;
      body.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      button.textContent = open ? 'Close' : 'Request a refund';
    };
    function seller() {
      if (optionsRequest && !config) {
        $('ferrySeller').textContent = 'Loading Direct Ferries booking options…';
        return;
      }
      const a = port(from.value), b = port(to.value), path = routePath(a, b);
      const route = path ? `${a} → ${b}` : '';
      const ad = config.affiliate || config.widget;
      $('ferrySeller').innerHTML = `<strong>Direct Ferries</strong>
        ${ad ? '<p>Ad · Aiva may earn a commission on your booking.</p>' : ''}
        <p>Compare ticket prices and choose passengers, vehicles, bikes, pets, cabins and flexible fares where available.</p>
        <div class="tk-actions">
          ${config.widget ? '<button type="button" class="tk-primary" id="ferryShowWidget" aria-controls="ferryWidget">Open booking search</button>' : ''}
          ${config.affiliate ? link(config.affiliate, 'Compare prices & book', true) : ''}
          ${path ? link(bookingUrl(path), route + ' tickets', !!config.affiliate) : config.affiliate ? '' : link(base, 'Compare prices & book')}
          ${link(bookingUrl('routes.htm'), 'All ferry routes', !!config.affiliate)}
        </div>
        <p>Links open in a new tab. Enter your trip details on Direct Ferries to check the total and book.</p>`;
      if ($('ferryShowWidget')) {
        const button = $('ferryShowWidget');
        const frame = $('ferryWidget');
        const label = () => {
          button.textContent = frame.childElementCount ? 'Close booking search' : 'Open booking search';
          button.setAttribute('aria-expanded', String(!!frame.childElementCount));
        };
        label();
        button.onclick = () => {
          if (frame.childElementCount) frame.replaceChildren();
          else {
            const widget = document.createElement('iframe');
            widget.title = 'Direct Ferries ticket search';
            widget.referrerPolicy = 'strict-origin';
            widget.src = config.widget;
            frame.append(widget);
          }
          label();
        };
      }
    }
    seller();
    async function loadOptions() {
      try {
        const res = await fetch('/api/travel/ferry-options', { signal: AbortSignal.timeout(6000) });
        if (!res.ok) throw new Error();
        config = await res.json();
      } catch {
        config = {};
        optionsRequest = null;
      }
      seller();
    }
    $('travel').addEventListener('aiva-category', e => {
      if (e.detail !== 'ferries' || optionsRequest) return;
      config = null;
      optionsRequest = loadOptions();
      seller();
    });

    function reset() {
      controller?.abort();
      message.textContent = '';
      box.replaceChildren();
      back.disabled = trip.value !== 'return';
      back.parentElement.hidden = back.disabled;
      back.min = out.value || today();
      if (!back.disabled && (!back.value || back.value < back.min)) back.value = add(back.min, 1);
      seller();
    }
    form.oninput = reset;
    $('ferrySwap').onclick = () => {
      [from.value, to.value] = [to.value, from.value];
      reset();
    };
    form.addEventListener('click', event => {
      const choice = event.target.closest('[data-pair]');
      if (choice) {
        [from.value, to.value] = pairs[Number(choice.dataset.pair)];
        reset();
        form.requestSubmit();
      }
    });
    section.addEventListener('aiva-sailing', e => {
      from.value = e.detail.from;
      to.value = e.detail.to;
      trip.value = 'single';
      out.value = e.detail.day >= today() ? e.detail.day : today();
      reset();
    });

    function dateStrip(input) {
      const day = input.value;
      return `<div class="tk-days" aria-label="Flexible dates">${[-3, -2, -1, 0, 1, 2, 3].map(n => {
        const d = add(day, n);
        const invalid = d < today() || (input === back && d < out.value) || (input === out && !back.disabled && d > back.value);
        return `<button type="button" data-date="${d}" aria-pressed="${!n}" ${invalid ? 'disabled' : ''}>${format(d)}</button>`;
      }).join('')}</div>`;
    }
    function sailing(route, low, a, b, day) {
      const path = routePath(a, b), fare = route.fare;
      const url = bookingUrl(path);
      const price = fare ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: fare.currency }).format(fare.amount) : '';
      return `<article class="tk-crossing"><div><strong>${esc(asDur(route.minutes))} · ${route.steps.length === 1 ? 'Direct' : 'With changes'}</strong>
        ${route.steps.map(s => `<div><b>${esc(s.departs)} → ${esc(s.arrives)}${s.arrivalDay && s.arrivalDay !== day ? ' ' + esc(format(s.arrivalDay)) : ''}</b> · ${esc(s.from)} → ${esc(s.to)}</div>
        <p>${esc([s.operator, s.line].filter(Boolean).join(' · '))}</p>`).join('')}
        <p>${esc(route.source)} · Local times · Includes walking time</p></div>
        <div>${price ? `<strong>${low ? 'Lowest · ' : ''}${esc(price)}</strong><p>Indicative transit fare</p>` : ''}
          <div class="tk-actions">${link(url, config.affiliate ? 'Ad · Check prices' : 'Check prices', !!config.affiliate)}</div></div></article>`;
    }
    async function leg(a, b, input, name, places, signal) {
      const group = document.createElement('div'), day = input.value;
      group.className = 'tk-leg';
      group.innerHTML = `<h4>${name} · ${esc(a)} → ${esc(b)}</h4>${dateStrip(input)}<div class="tk-times" role="status">Checking sailing times…</div>`;
      box.append(group);
      const times = group.querySelector('.tk-times');
      group.querySelector('.tk-days').onclick = e => {
        const day = e.target.closest('button')?.dataset.date;
        if (!day || day === input.value) return;
        input.value = day;
        form.requestSubmit();
      };
      try {
        const [p, q] = await places;
        const tz = Object.keys(zones).find(t => zones[t].split('|').includes(a)) || '';
        const params = new URLSearchParams({ from: p.point, to: q.point, cc: p.cc, tz, day });
        const res = await fetch('/api/travel/sailings?' + params, { signal });
        if (!res.ok) throw new Error();
        const { routes } = await res.json();
        if (!routes.length) {
          times.textContent = 'No public timetable matches this date. Check the seller for additional crossings.';
        } else {
          times.removeAttribute('role');
          const rows = routes.map((r, index) => ({ index, minutes: r.minutes, clock: r.steps[0].departs,
            time: Date.parse(r.steps[0].start), direct: r.steps.length === 1, operators: r.steps.map(s => s.operator), fare: r.fare }));
          results(times, rows, (index, low) => sailing(routes[index], low, a, b, day));
        }
      } catch {
        times.textContent = 'Aiva could not load these sailing times. Try a nearby port or check with Direct Ferries.';
      }
      if (!times.querySelector('.tk-crossing')) {
        const url = bookingUrl(routePath(a, b));
        times.insertAdjacentHTML('beforeend', `<div class="tk-actions">${link(url, config.affiliate ? 'Ad · Check Direct Ferries' : 'Check Direct Ferries', !!config.affiliate)}</div>`);
      }
    }
    form.onsubmit = async e => {
      e.preventDefault();
      reset();
      const a = port(from.value), b = port(to.value);
      if (!a || !b || a.toLowerCase() === b.toLowerCase()) {
        message.textContent = 'Enter two different ports or cities.';
        return;
      }
      if (out.value < today()) { message.textContent = 'Choose a sailing date from today onwards.'; return; }
      const search = controller = new AbortController();
      const { signal } = search;
      const timeout = setTimeout(() => search.abort(), 60000);
      const lookup = async text => {
        const res = await fetch('/api/travel/place?q=' + encodeURIComponent(text), { signal });
        if (!res.ok) throw new Error();
        const p = await res.json();
        if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) throw new Error();
        return { point: p.lat + ',' + p.lon, cc: p.countryCode || '' };
      };
      if (!config) await optionsRequest;
      if (signal.aborted) return;
      const places = Promise.all([lookup(a), lookup(b)]);
      const legs = [leg(a, b, out, 'Outbound', places, signal)];
      if (!back.disabled) legs.push(leg(b, a, back, 'Return', places.then(([p, q]) => [q, p]), signal));
      await Promise.all(legs).finally(() => clearTimeout(timeout));
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
