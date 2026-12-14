/* Aiva Search: one category at a time.
   Before this, the travel page opened five search forms at once (flights, journey planner, Aiva Train, Aiva Tram,
   Car Rental) and two extra tab bars repeated the Flights/Hotels switch and the airport-transfer modes.
   This script, loaded last, replaces those with one category bar and shows only the chosen category:
     Flights · Hotels · Ferries · Trains · Trams · Car rental · Holidays · Journeys (planner: train, coach, metro, tram, ferry, walk) · SOS
   It renders, prices and books nothing. The original tab elements stay in the page (hidden) and are still used to
   switch the existing views, so all search, booking and payment code paths are unchanged:
     - airport transfers (taxi, car, train, metro, tram, bus, walk, ride) stay in the transfer card after a flight search;
     - departures and Aiva Maps sit under Journeys;
     - secondary fields (children, infants, cabin, flexible dates) and hotel filters move under expandable sections.
   If any code scrolls a section of another category into view (the journey planner handing a trip to Aiva Train,
   a payment return, a #car link), the bar switches to that category first, so nothing opens out of sight. */
(() => {
  const $ = (id) => document.getElementById(id);
  const KEY = 'aiva-search-category';
  const CATS = [
    ['flights', '✈️', 'Flights'], ['ferries', '⛴️', 'Ferries'], ['trains', '🚆', 'Trains'], ['journeys', '🚌', 'Public transport'], ['road', '🛣️', 'Road routes'], ['trams', '🚊', 'Trams'],
    ['car', '🚗', 'Car rental'], ['hotels', '🏨', 'Hotels'], ['holidays', '🏝️', 'Holidays'], ['sos', '🆘', 'SOS']
  ];
  const IDS = CATS.map((c) => c[0]);
  let section, current = '';

  const CSS = `
  #travel .asu-bar{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:2px 2px 10px;margin:2px 0 6px;-webkit-overflow-scrolling:touch}
  #travel .asu-bar::-webkit-scrollbar{display:none}
  #travel .asu-bar button{flex:0 0 auto;display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:0 16px;border-radius:999px;
    border:1px solid #dcd8f0;background:#fff;color:#1f2340;font:600 15px/1 inherit;font-family:inherit;cursor:pointer;
    transition:background .15s,color .15s,border-color .15s,box-shadow .15s}
  #travel .asu-bar button:hover{border-color:#b9b0ec}
  #travel .asu-bar button[aria-selected="true"]{background:#5b3fd6;border-color:#5b3fd6;color:#fff;box-shadow:0 6px 16px rgba(91,63,214,.25)}
  #travel .asu-bar button:focus-visible{outline:3px solid #f3c876;outline-offset:2px}
  #travel .asu-bar .asu-sos{border-color:#f1c4c4;color:#b4232a}
  #travel .asu-bar .asu-sos[aria-selected="true"]{background:#b4232a;border-color:#b4232a;color:#fff;box-shadow:0 6px 16px rgba(180,35,42,.25)}
  #travel .asu-more{margin:6px 0 4px}
  #travel .asu-more>summary,#travel .asu-filters>summary{cursor:pointer;list-style:none;display:inline-flex;align-items:center;gap:6px;
    min-height:40px;font-weight:600;color:#5b3fd6;padding:0 4px;border-radius:8px}
  #travel .asu-more>summary::-webkit-details-marker,#travel .asu-filters>summary::-webkit-details-marker{display:none}
  #travel .asu-more>summary::after,#travel .asu-filters>summary::after{content:"▾";font-size:12px;transition:transform .15s}
  #travel .asu-more[open]>summary::after,#travel .asu-filters[open]>summary::after{transform:rotate(180deg)}
  #travel .asu-more>summary:focus-visible,#travel .asu-filters>summary:focus-visible{outline:3px solid #f3c876}
  #asHotelFilters input[type="number"]{width:6em;min-height:38px;border:1px solid #dcd8e5;border-radius:8px;padding:6px;color:inherit;background:#fff}
  #travel .asu-filters{padding:0 14px 6px}
  #travel[data-asu] #asKind,#travel[data-asu] #asTabs{display:none!important}
  #travel[data-asu]:not([data-asu="flights"]):not([data-asu="hotels"]) :is(#asTripType,#asForm,#asMulti,.asu-more,#asStatus){display:none!important}
  #travel:not([data-asu="ferries"]) #asFerries{display:none!important}
  #travel:is([data-asu="ferries"],[data-asu="trains"],[data-asu="trams"],[data-asu="holidays"]) :is(#asGrid,#asFReview,#asReview,#esTravelCard,#awDest){display:none!important}
  #travel[data-asu]:not([data-asu="holidays"]) #asHolidays{display:none!important}
  #travel:is([data-asu="trains"],[data-asu="trams"],[data-asu="car"]) #asGrid{display:none!important}
  #travel[data-asu]:not([data-asu="trains"]) #asRailTrain,#travel[data-asu]:not([data-asu="trams"]) #asRailTram,
  #travel[data-asu]:not([data-asu="car"]) #asCar{display:none!important}
  #travel:is([data-asu="flights"],[data-asu="hotels"]):not(.asu-searched) #asGrid :is([data-as="transfers"],[data-as="trip"]){display:none!important}
  #travel[data-asu="journeys"]:not(.asu-searched) #asGrid .as-card:has(#asTransport){display:none!important}
  @media(max-width:700px){#travel .asu-bar{margin-left:-2px;margin-right:-2px}#travel .asu-bar button{padding:0 14px;font-size:14px}}
  #travel .asu-bar{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;overflow:visible;margin:12px 0;padding:6px;border:1px solid #d8e3df;border-radius:16px;background:#f3f7f5}
  #travel .asu-bar button{justify-content:flex-start;padding:8px 12px;min-width:0;border-radius:10px;background:transparent;border:1px solid transparent;color:#213f39;font-size:14px;line-height:1.2}
  #travel .asu-bar button[aria-selected="true"]{color:white;background:#164d43;border-color:#164d43;box-shadow:0 2px 6px #123b3226}
  #travel .asu-flight-summary{border-left:3px solid #23715f;padding:10px 12px;background:#edf6f2;color:#173e36;font-weight:650;border-radius:4px;margin:0 0 12px}
  #travel .as-head h2 u{text-decoration:none}
  #travel[data-asu="road"] #asGrid [data-as]:not(:has(#asPlan)),#travel[data-asu="road"] #asPlanModes,#travel[data-asu="road"] .as-plan-row:has(#asPlanDate){display:none!important}
  #travel:not([data-asu="road"]) .road-results,#travel[data-asu="road"] .transit-results{display:none}
  #travel .as-plan-swap{align-self:end;min-height:40px}
  #travel .as-plan-card details{margin-top:8px}#travel .as-plan-card summary{cursor:pointer;font-weight:650;padding:6px 0}
  @media(max-width:520px){#travel .asu-bar{grid-template-columns:repeat(2,minmax(0,1fr))}#travel .asu-bar button{min-height:44px}}
  @media(prefers-reduced-motion:reduce){#travel .asu-bar button,#travel .asu-more>summary::after,#travel .asu-filters>summary::after{transition:none}}`;

  const tab = (name) => document.querySelector(`#asTabs [data-as-tab="${name}"]`);
  const kind = () => document.querySelector('#asKind [data-as-kind].active')?.dataset.asKind || 'flights';

  function setKind(k) {
    if (kind() !== k) document.querySelector(`#asKind [data-as-kind="${k}"]`)?.click();
  }

  function apply(cat, { save = true, focus = false } = {}) {
    if (!IDS.includes(cat)) cat = 'flights';
    current = cat;
    section.dataset.asu = cat;
    if (cat === 'flights' || cat === 'hotels') { setKind(cat); tab(cat)?.click(); }
    else if (cat === 'journeys' || cat === 'road') tab('transport')?.click();
    else if (cat === 'sos') tab('sos')?.click();
    for (const b of section.querySelectorAll('.asu-bar [role="tab"]')) {
      const on = b.dataset.asu === cat;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    }
    section.dispatchEvent(new CustomEvent('aiva-category', { detail: cat }));
    if (save && new URLSearchParams(location.search).has('tickets')) {
      const url = new URL(location.href);
      if (['trains', 'trams', 'ferries', 'holidays'].includes(cat)) url.searchParams.set('tickets', cat);
      else url.searchParams.delete('tickets');
      history.replaceState(history.state, '', url);
    }
    if (save) { try { localStorage.setItem(KEY, cat); } catch { /* storage unavailable */ } }
  }

  /* Which category owns an element, or '' when it is shared or outside Aiva Search. */
  function owner(el) {
    if (!el || !section || !section.contains(el)) return '';
    if (el.closest('#asFerries')) return 'ferries';
    if (el.closest('#asRailTrain')) return 'trains';
    if (el.closest('#asRailTram')) return 'trams';
    if (el.closest('#asCar')) return 'car';
    if (el.closest('#asHolidays')) return 'holidays';
    const card = el.closest('#asGrid [data-as]');
    if (!card) return '';
    const as = card.dataset.as;
    if (as === 'sos') return 'sos';
    if (as === 'hotels') return 'hotels';
    if (as === 'flights') return 'flights';
    if (as === 'transport' || as === 'maps') return current === 'road' ? 'road' : 'journeys';
    if (as === 'transfers') return current === 'flights' ? '' : 'flights';
    if (as === 'trip') return current === 'flights' || current === 'hotels' ? '' : kind();
    return '';
  }

  function follow(el) {
    const cat = owner(el);
    if (cat && cat !== current) apply(cat);
    if (cat === 'flights' || cat === 'hotels') section.classList.add('asu-searched');
  }

  function wrap(el, cls, label) {
    if (!el || el.parentElement?.classList.contains(cls)) return;
    const d = document.createElement('details');
    d.className = cls;
    const s = document.createElement('summary');
    s.textContent = label;
    el.parentNode.insertBefore(d, el);
    d.append(s, el);
  }

  function start() {
    section = $('travel');
    if (!section || !$('asKind') || !$('asTabs') || !$('asGrid')) return;
    const style = document.createElement('style');
    style.id = 'aiva-search-ui-v1';
    style.textContent = CSS;
    document.head.appendChild(style);

    const bar = document.createElement('div');
    bar.className = 'asu-bar';
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', 'What to search');
    bar.innerHTML = CATS.map(([id, icon, label]) =>
      `<button type="button" role="tab" data-asu="${id}" aria-selected="false" tabindex="-1"${id === 'sos' ? ' class="asu-sos"' : ''}><span aria-hidden="true">${icon}</span>${label}</button>`).join('');
    $('asKind').before(bar);
    bar.addEventListener('click', (e) => { const b = e.target.closest('[data-asu]'); if (b) apply(b.dataset.asu); });
    bar.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const i = IDS.indexOf(current);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? IDS.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + IDS.length) % IDS.length;
      apply(IDS[next], { focus: true });
    });

    wrap($('asOpts'), 'asu-more', 'More options: children, infants, cabin, flexible dates');
    wrap($('asHotelFilters'), 'asu-filters', 'Filter hotels');
    $('asHotelFilters').parentElement.open = true;

    /* Results for flights and hotels bring their transfer and trip cards with them once a search has started. */
    $('asForm')?.addEventListener('submit', () => section.classList.add('asu-searched'));

    /* Anything scrolled into view inside Aiva Search switches to its category first. */
    const native = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (...args) {
      try { follow(this); } catch { /* never block the scroll */ }
      return native.apply(this, args);
    };

    document.addEventListener('click', e => {
      const begin = e.target.closest('[data-travel-start]')?.dataset.travelStart;
      if (begin === 'flights' || begin === 'holidays') apply(begin);
    });
    const ticketTabs = ['ferries', 'trains', 'trams'];
    section.addEventListener('click', e => {
      const ticket = e.target.closest('[data-ticket-tab]')?.dataset.ticketTab;
      if (!ticketTabs.includes(ticket)) return;
      const ports = e.target.closest('[data-port-from]')?.dataset;
      if (ticket === 'ferries' && ports) {
        $('asFerries')?.dispatchEvent(new CustomEvent('aiva-sailing', {
          detail: { from: ports.portFrom, to: ports.portTo, day: ports.portDay }
        }));
      }
      apply(ticket, { focus: true });
      bar.scrollIntoView({ block: 'start' });
    });
    const requested = new URLSearchParams(location.search).get('tickets');
    let cat = ticketTabs.includes(requested) || requested === 'holidays' ? requested : '';
    if (location.hash === '#car') cat = 'car';
    else if (new URLSearchParams(location.search).get('aivaMap')) cat = 'journeys';
    else if (($('asReview') && !$('asReview').hidden) || ($('asFReview') && !$('asFReview').hidden)) cat = kind();
    if (!cat) { try { cat = localStorage.getItem(KEY) || ''; } catch { /* storage unavailable */ } }
    apply(cat || kind(), { save: false });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
