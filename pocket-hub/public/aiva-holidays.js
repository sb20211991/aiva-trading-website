/* Aiva Holidays: flight + hotel packages sold by Trip.com through a tracked affiliate link.
   The card ships hidden and appears only when /api/travel/holiday-options returns a Trip.com link.
   Aiva never builds, prices or sells a package: selling flight-inclusive packages itself would make Aiva the
   package organiser and bring it under the CAA's ATOL rules, so no package prices are shown here. */
(() => {
  const card = document.getElementById('asHolidays');
  const body = document.getElementById('asHolidaysBody');
  if (!card || !body) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const link = window.AivaTickets?.link ||
    ((href, text, ad = false) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer${ad ? ' sponsored' : ''}">${esc(text)} <span aria-hidden="true">↗</span></a>`);
  const isTripCom = href => {
    try { const u = new URL(href); return u.protocol === 'https:' && /(^|\.)trip\.com$/.test(u.hostname); } catch { return false; }
  };

  function show(url) {
    body.innerHTML = `<p class="mini">Ad · Aiva may earn a commission on your booking.</p>
      <p>Book your flight and hotel together as one holiday. Trip.com sells the package, takes the payment and handles changes, cancellations and customer service under its own terms.</p>
      <div class="tk-actions">${link(url, 'Search holiday packages on Trip.com', true)}</div>
      <p class="mini">Opens Trip.com in a new tab. Before you pay, check what is included (flights, hotel, baggage and transfers) and the financial protection Trip.com states for your package.</p>`;
    card.hidden = false;
  }

  fetch('/api/travel/holiday-options', { signal: AbortSignal.timeout(6000) })
    .then(res => (res.ok ? res.json() : {}))
    .then(config => { if (config && isTripCom(config.affiliate)) show(config.affiliate); })
    .catch(() => { /* No link, no card: it stays hidden. */ });
})();
