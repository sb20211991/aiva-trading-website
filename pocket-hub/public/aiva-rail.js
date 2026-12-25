/* Aiva Train and Aiva Tram.
   Two dedicated sections inside Aiva Search: station and address search, nearby station detection from the
   device's location, live train and tram journeys with real platforms, delays and cancellations, and an
   in-app checkout that only appears when an authorised rail distributor can quote a fare and take payment.
   Optional seller links are independent of the in-app checkout and never imply an order.
   Data: /api/rail/* (Transitous / MOTIS over open GTFS and GTFS-realtime feeds). Fares and tickets: the
   distributor connected through /api/rail/order, never invented here. */
(() => {
  const SVG = {
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    train: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2.8" width="14" height="14.2" rx="3.2"/><path d="M5 10.2h14"/><circle cx="9" cy="13.6" r="1.15" fill="currentColor" stroke="none"/><circle cx="15" cy="13.6" r="1.15" fill="currentColor" stroke="none"/><path d="M8.6 20.8l1.9-3.8M15.4 20.8l-1.9-3.8M7.4 20.8h9.2"/></svg>',
    tram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16.6V9.4A3.4 3.4 0 0 1 7.4 6h9.2A3.4 3.4 0 0 1 20 9.4v7.2"/><path d="M4 12.6h16"/><path d="M9 6V3.6h6V6M12 3.6V1.8"/><circle cx="8" cy="17.8" r="1.5"/><circle cx="16" cy="17.8" r="1.5"/><path d="M4 16.6h16M9.4 9.4h1.8M12.8 9.4H14.6"/></svg>',
    metro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3.5" width="16" height="14" rx="4"/><path d="M4 11h16"/><circle cx="8.5" cy="14.2" r="1.15" fill="currentColor" stroke="none"/><circle cx="15.5" cy="14.2" r="1.15" fill="currentColor" stroke="none"/><path d="M7.5 21l2.2-3.5M16.5 21l-2.2-3.5"/></svg>',
    walk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="4" r="1.8"/><path d="M11.5 21l1.6-5.2-2.4-2.1.7-4.3 3 2.1 2.2 1.3M9.4 10.4L8 14l2.3 1.6"/><path d="M13.1 15.8l1.9 5.2"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>',
    swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M7 4L4 7M7 4l3 3M17 20V4M17 20l3-3M17 20l-3-3"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4.3-4.3"/></svg>',
    live: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/><path d="M6.5 17.5a7.8 7.8 0 0 1 0-11M17.5 6.5a7.8 7.8 0 0 1 0 11"/></svg>',
    ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h13A2.5 2.5 0 0 1 21 8.5v1.2a2.3 2.3 0 0 0 0 4.6v1.2A2.5 2.5 0 0 1 18.5 18h-13A2.5 2.5 0 0 1 3 15.5v-1.2a2.3 2.3 0 0 0 0-4.6z"/><path d="M12 7v2.4M12 11.6v1.2M12 14.8V17"/></svg>'
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const TICKETS = 'aiva-rail-tickets-v1';
  const dur = (m) => (m == null ? '' : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
  const dist = (m) => (m == null ? '' : m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${m} m`);
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const soon = () => { const d = new Date(Date.now() + 30 * 60000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const money = (n, c) => { try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: c || 'GBP', maximumFractionDigits: 2 }).format(n); } catch { return `${c} ${n}`; } };
  const dayLabel = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : ''; };
  const readTickets = () => { try { const d = JSON.parse(localStorage.getItem(TICKETS) || '[]'); return Array.isArray(d) ? d : []; } catch { return []; } };
  const writeTickets = (list) => { try { localStorage.setItem(TICKETS, JSON.stringify(list.slice(0, 40))); } catch { /* storage full or blocked */ } };

  const STYLE = `
  .rail-card{margin-top:18px;border:1px solid #e3e6f3;box-shadow:0 3px 14px #1d29400f}
  .rail-card .as-card-head{align-items:flex-start;border-bottom:0;padding-bottom:0}
  .rail-brand{display:flex;gap:12px;align-items:center;min-width:0}
  .rail-mark{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;flex:none;color:#fff;background:linear-gradient(140deg,#2f4b7c,#12224a)}
  .rail-card[data-rail-section="tram"] .rail-mark{background:linear-gradient(140deg,#1d7a6c,#0d3f47)}
  .rail-mark svg{width:19px;height:19px}
  .rail-brand h3{margin:0;font-size:19px;color:#1c2554;display:flex;align-items:center;gap:8px}
  .rail-brand p{margin:2px 0 0;color:#64708a;font-size:12.5px;line-height:1.4}
  .rail-tag{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:800;letter-spacing:.03em;text-transform:uppercase;color:#0f6b52;background:#e8f6ef;border-radius:999px;padding:5px 10px;white-space:nowrap}
  .rail-tag svg{width:13px;height:13px}
  .rail-tag.off{color:#8a5a12;background:#fdf3e2}
  .rail-body{padding-top:0}
  .rail-form{display:grid;gap:10px;margin:12px 0 6px}
  .rail-row{display:grid;grid-template-columns:1.15fr auto 1.15fr;gap:9px;align-items:end}
  .rail-row.second{grid-template-columns:repeat(4,minmax(0,1fr))}
  .rail-row.second .rail-go{grid-column:1/-1}
  .rail-bike{display:flex;align-items:center;gap:8px;min-height:44px;font-size:14px;font-weight:600;cursor:pointer}
  .rail-bike input{width:20px;height:20px;margin:0}
  .rail-field{display:grid;gap:4px;min-width:0;font-size:12px;font-weight:700;color:#5b6884}
  .rail-field input[type=text],.rail-field input:not([type]),.rail-field input[type=date],.rail-field input[type=time],.rail-field select{width:100%;box-sizing:border-box;padding:10px 11px;border:1px solid #dbe1ee;border-radius:11px;background:#fff;font:inherit;font-size:14px;font-weight:600;color:#12203c}
  .rail-field input:focus,.rail-field select:focus{outline:none;border-color:#2f4b7c;box-shadow:0 0 0 3px #2f4b7c22}
  .rail-input{display:flex;align-items:center;gap:4px}
  .rail-input input{flex:1;min-width:0}
  .rail-geo{flex:none;width:38px;height:40px;display:grid;place-items:center;border:1px solid #dbe1ee;background:#f7f8fd;border-radius:10px;color:#2f4b7c;cursor:pointer}
  .rail-geo svg{width:18px;height:18px}
  .rail-geo:hover{background:#eef1fb}
  .rail-swap{width:38px;height:40px;border:1px solid #dbe1ee;background:#fff;border-radius:10px;color:#5b6884;display:grid;place-items:center;cursor:pointer}
  .rail-swap svg{width:17px;height:17px}
  .rail-go{width:100%;border:0;border-radius:11px;padding:12px 16px;font:inherit;font-weight:800;color:#fff;background:linear-gradient(135deg,#2f4b7c,#12224a);display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer}
  .rail-card[data-rail-section="tram"] .rail-go{background:linear-gradient(135deg,#1d7a6c,#0d3f47)}
  .rail-go svg{width:17px;height:17px}
  .rail-go:disabled{opacity:.6;cursor:default}
  .rail-suggest{border:1px solid #e1e5f0;border-radius:12px;background:#fff;box-shadow:0 10px 24px #16213c14;padding:5px;display:grid;gap:2px}
  .rail-suggest[hidden]{display:none}
  .rail-suggest button{display:flex;align-items:center;gap:9px;width:100%;text-align:left;border:0;background:none;padding:9px 10px;border-radius:9px;font:inherit;color:#16213c;cursor:pointer}
  .rail-suggest button:hover,.rail-suggest button:focus-visible{background:#f2f5fc;outline:none}
  .rail-suggest small{display:block;color:#6b7791;font-size:11.5px}
  .rail-suggest .rail-kind{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:#2f4b7c;background:#eef2fb;border-radius:6px;padding:3px 6px;margin-left:auto}
  .rail-msg{margin:8px 0;font-size:13px;line-height:1.45;border-radius:11px;padding:10px 12px;background:#f1f5fd;color:#33507a}
  .rail-msg.err{background:#fdeeee;color:#9b2335}
  .rail-msg.ok{background:#eaf7f1;color:#0f6b52}
  .rail-msg[hidden]{display:none}
  .rail-nearby{display:flex;flex-wrap:wrap;gap:7px;margin:4px 0 10px}
  .rail-nearby[hidden]{display:none}
  .rail-nearby button{border:1px solid #dbe1ee;background:#fff;border-radius:999px;padding:7px 11px;font:inherit;font-size:12.5px;font-weight:700;color:#22304d;cursor:pointer}
  .rail-nearby button:hover{border-color:#2f4b7c;color:#1c3260}
  .rail-board{border:1px solid #e6e9f2;border-radius:13px;padding:11px 13px;background:#fbfcff;margin:0 0 12px}
  .rail-board h4{margin:0 0 6px;font-size:13px;color:#1c2554;display:flex;align-items:center;gap:7px}
  .rail-board-row{display:grid;grid-template-columns:52px 1fr auto;gap:10px;align-items:baseline;font-size:13px;padding:5px 0;border-top:1px dashed #e7eaf2}
  .rail-board-row:first-of-type{border-top:0}
  .rail-board-row b{font-variant-numeric:tabular-nums}
  .rail-board-row .late{color:#b45309;font-weight:700}
  .rail-board-row .cancelled{color:#aa3246;font-weight:700}
  .rail-summary{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin:0 0 8px;font-size:12.5px;color:#64708a}
  .rail-trip{display:grid;grid-template-columns:1fr auto;gap:12px;border:1px solid #e6e9f2;border-radius:14px;padding:12px 13px;margin:0 0 10px;background:#fff}
  .rail-trip.best{border-color:#2f4b7c;box-shadow:0 0 0 2px #2f4b7c1f}
  .rail-trip-head{display:flex;align-items:baseline;gap:9px;flex-wrap:wrap}
  .rail-trip-head .times{font-size:17px;font-weight:900;letter-spacing:-.2px;color:#111d3a;font-variant-numeric:tabular-nums}
  .rail-trip-head .dur{font-size:13px;color:#4d5a75;font-weight:700}
  .rail-badge{font-size:10.5px;font-weight:800;letter-spacing:.03em;text-transform:uppercase;border-radius:999px;padding:4px 8px;background:#eef2fb;color:#2f4b7c}
  .rail-badge.cheap{background:#e8f6ef;color:#0f6b52}
  .rail-badge.live{background:#fdeeee;color:#9b2335}
  .rail-badge.cancel{background:#fdecee;color:#aa3246}
  .rail-leg{display:grid;grid-template-columns:20px 1fr;gap:8px;margin-top:7px;font-size:13px;color:#22304d}
  .rail-leg svg{width:16px;height:16px;margin-top:2px;color:#4d5a75}
  .rail-leg small{display:block;color:#6b7791;font-size:11.5px;margin-top:1px}
  .rail-side{display:flex;flex-direction:column;align-items:flex-end;gap:7px;min-width:112px}
  .rail-price{font-size:20px;font-weight:900;color:#111d3a;letter-spacing:-.4px;text-align:right}
  .rail-price small{display:block;font-size:10.5px;font-weight:700;color:#6b7791;letter-spacing:0;margin-top:2px}
  .rail-nofare{font-size:12px;font-weight:700;color:#6b7791;text-align:right;max-width:132px;line-height:1.35}
  .rail-select{border:0;border-radius:10px;padding:10px 14px;font:inherit;font-weight:800;font-size:13px;background:#2f4b7c;color:#fff;cursor:pointer;white-space:nowrap}
  .rail-card[data-rail-section="tram"] .rail-select,.rail-card[data-rail-section="tram"] .rail-checkout .pay{background:#1d7a6c}
  .rail-checkout{border:1px solid #d9e1f1;border-radius:18px;padding:0;margin:14px 0;background:#fff;overflow:hidden;box-shadow:0 10px 30px #16213c14}
  .rail-card[data-rail-section="tram"] .rail-checkout{border-color:#cfe3de}
  .rail-checkout-head{display:flex;align-items:center;gap:10px;padding:13px 14px;background:linear-gradient(180deg,#f7f9fe,#fff);border-bottom:1px solid #eef1f7}
  .rail-checkout-head .rail-mark{width:30px;height:30px;border-radius:9px}
  .rail-checkout-head .rail-mark svg{width:17px;height:17px}
  .rail-checkout-head h4{margin:0;font-size:15px;line-height:1.25;color:#1c2554}
  .rail-checkout-head p{margin:1px 0 0;color:#6b7791;font-size:11.5px}
  .rail-close{margin-left:auto;flex:none;width:38px;height:38px;display:grid;place-items:center;border:1px solid #e0e6f2;background:#fff;border-radius:11px;color:#33415c;cursor:pointer}
  .rail-close svg{width:17px;height:17px}
  .rail-close:hover{background:#f1f5fd}
  .rail-trip-summary{display:grid;gap:2px;padding:12px 14px;border-bottom:1px solid #eef1f7;background:#fbfcff}
  .rail-route{display:flex;align-items:center;gap:7px;font-size:14.5px;color:#111d3a;flex-wrap:wrap}
  .rail-route b{font-weight:800}
  .rail-route span{color:#8a95ac}
  .rail-trip-summary .mini{margin:0;color:#6b7791;font-size:11.5px}
  .rail-checkout-body{padding:12px 14px 14px}
  .rail-checkout-section{margin:13px 0 14px}
  .rail-checkout-section h5{margin:0 0 7px;font-size:10.5px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:#6b7791}
  .rail-note{background:#f1f5fd;border-radius:11px;padding:11px 12px;font-size:12.5px;line-height:1.5;color:#33507a;margin:10px 0}
  .rail-note.warn{background:#fff6e8;color:#7a5316}
  .rail-pax{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
  .rail-pax label{display:grid;gap:4px;font-size:11.5px;font-weight:700;color:#5b6884}
  .rail-pax input{padding:10px 11px;border:1px solid #dbe1ee;border-radius:10px;font:inherit;font-size:13px;font-weight:600;color:#12203c;width:100%;box-sizing:border-box;min-height:44px}
  .rail-pax input:focus{outline:none;border-color:#2f4b7c;box-shadow:0 0 0 3px #2f4b7c22}
  .rail-pm-row{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
  .rail-pm{font-size:10.5px;font-weight:800;letter-spacing:.01em;color:#33415c;background:#f2f5fc;border:1px solid #e3e8f4;border-radius:6px;padding:4px 7px;white-space:nowrap}
  .rail-pm.wallet{background:#0d1730;border-color:#0d1730;color:#fff}
  .rail-secure{margin:8px 0 0;color:#6b7791;font-size:11.5px;line-height:1.45}
  .rail-paybar{display:grid;gap:9px;padding:12px 14px calc(12px + env(safe-area-inset-bottom));border-top:1px solid #eef1f7;background:#fff;position:sticky;bottom:0}
  .rail-total-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;font-size:12px;font-weight:700;color:#6b7791}
  .rail-total{font-size:20px;font-weight:900;color:#111d3a;letter-spacing:-.3px}
  .rail-pay{border:0;border-radius:12px;padding:14px 16px;font:inherit;font-weight:800;font-size:15px;color:#fff;background:#2f4b7c;cursor:pointer;width:100%;min-height:50px}
  .rail-card[data-rail-section="tram"] .rail-pay{background:#1d7a6c}
  .rail-pay:disabled{opacity:.55;cursor:default}
  .rail-tickets{margin:14px 0 4px}
  .rail-tickets h4{margin:0 0 8px;font-size:14px;color:#1c2554;display:flex;gap:7px;align-items:center}
  .rail-tickets h4 svg{width:16px;height:16px}
  .rail-ticket{display:grid;grid-template-columns:auto 1fr;gap:12px;border:1px solid #dfe5f0;border-radius:13px;padding:11px 12px;margin-bottom:9px;background:#fff}
  .rail-ticket .qr{width:88px;height:88px;background:#fff;border-radius:8px;display:grid;place-items:center;overflow:hidden}
  .rail-ticket .qr svg{width:88px;height:88px;display:block}
  .rail-ticket b{font-size:13.5px;color:#111d3a}
  .rail-ticket small{display:block;color:#64708a;font-size:11.5px;margin-top:2px;line-height:1.4}
  .rail-ticket .pnr{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:800;letter-spacing:.06em;color:#1c2554}
  .rail-attrib{margin:14px 0 0;padding-top:10px;border-top:1px solid #eef1f7;color:#6b7791;line-height:1.5}
  @media(max-width:760px){.rail-row,.rail-row.second{grid-template-columns:1fr}.rail-swap{justify-self:start;width:100%}.rail-trip{grid-template-columns:1fr}.rail-side{flex-direction:row;align-items:center;justify-content:space-between;width:100%}.rail-nofare{text-align:left;max-width:none}
    .rail-pax{grid-template-columns:1fr;gap:10px}.rail-pax input{font-size:16px;padding:12px 13px;min-height:48px}
    .rail-checkout{margin:12px 0;border-radius:16px}.rail-checkout-head{padding:12px}.rail-close{width:40px;height:40px}
    .rail-checkout-body{padding:12px 12px 0}.rail-trip-summary{padding:11px 12px}
    .rail-paybar{padding:11px 12px calc(11px + env(safe-area-inset-bottom));box-shadow:0 -6px 18px #16213c0f}
    .rail-total{font-size:19px}.rail-pay{min-height:52px;font-size:16px}}`;

  function style() {
    if (document.getElementById('aivaRailStyles')) return;
    const el = document.createElement('style');
    el.id = 'aivaRailStyles';
    el.textContent = STYLE;
    document.head.appendChild(el);
  }

  function mount(mode) {
    const key = mode === 'tram' ? 'Tram' : 'Train';
    const body = $('rail' + key + 'Body');
    if (!body) return null;
    const noun = mode === 'tram' ? 'tram' : 'train';
    const train = mode === 'train';
    let places;
    const ready = train ? import('./aiva-rail-places.js').then(m => { places = m; }).catch(() => {}) : Promise.resolve();
    const examples = [['London', 'Paris'], ['Paris', 'Lyon'], ['London', 'Manchester']];
    const field = (id, label, hint) => `<div class="rail-end">
      <label class="rail-field" for="rail${key}${id}">${label}</label>
      <div class="rail-input">
        <input id="rail${key}${id}" placeholder="${train ? hint : 'Station, hotel or address'}" maxlength="120"
          aria-label="Travelling ${label.toLowerCase()}" role="combobox" aria-autocomplete="list" aria-expanded="false"
          aria-controls="rail${key}Suggest" dir="auto" spellcheck="false" autocorrect="off" enterkeyhint="${id === 'From' ? 'next' : 'search'}">
        ${id === 'From' ? `<button type="button" class="rail-geo" data-rail-geo aria-label="Use my current location">${SVG.pin}</button>` : ''}
      </div>
    </div>`;
    body.innerHTML = `<form class="rail-form" id="rail${key}Form" autocomplete="off" novalidate>
      ${train ? '<p class="rail-hint">Try a city name like London, Londres or لندن.</p>' : `<div class="rail-modes" role="group" aria-label="Urban rail mode" style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="rail-chip active" data-rail-submode="tram" aria-pressed="true">Tram</button><button type="button" class="rail-chip" data-rail-submode="metro" aria-pressed="false">Metro</button><button type="button" class="rail-chip" data-rail-submode="urban" aria-pressed="false">Tram &amp; Metro</button></div>`}
      <div class="rail-row rail-ends">
        ${field('From', 'From', 'City or station, e.g. London')}
        <button type="button" class="rail-swap" data-rail-swap aria-label="Swap starting point and destination">${SVG.swap}</button>
        ${field('To', 'To', 'City or station, e.g. Paris')}
      </div>
      <div class="rail-suggest" id="rail${key}Suggest" role="listbox" aria-label="Matching cities, stations and places" hidden></div>
      <span class="rail-announcement" role="status" aria-live="polite"></span>
      <div class="rail-row second">
        <label class="rail-field">Date<input id="rail${key}Date" type="date" aria-label="Travel date"></label>
        <label class="rail-field">Time preference<select id="rail${key}When"><option value="depart">Depart after</option><option value="arrive">Arrive by</option></select></label>
        <label class="rail-field">Time<input id="rail${key}Time" type="time" aria-label="Travel time"></label>
        <label class="rail-field">Travellers<select id="rail${key}Pax" aria-label="Travellers">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<option value="${n}">${n}</option>`).join('')}</select></label>
        <label class="rail-bike"><input type="checkbox" id="rail${key}Bike"> 🚲 Travelling with a bike</label>
        <button class="rail-go" id="rail${key}Go" type="submit">${SVG.search}Search ${noun}s</button>
      </div>
      ${train ? `<div class="rail-examples" aria-label="Popular routes" role="group">
        ${examples.map(([a, b], i) => `<button type="button" data-rail-example="${i}">${a} → ${b}</button>`).join('')}
      </div>` : ''}
    </form>
    <div id="rail${key}Seller"></div>
    <div id="rail${key}Refund"></div>
    <div class="rail-nearby" id="rail${key}Nearby" hidden></div>
    <div class="rail-msg" id="rail${key}Msg" role="status" aria-live="polite" hidden></div>
    <div class="rail-results" id="rail${key}Results"><div class="rail-summary"><span>Search a route to see live ${noun} times.</span></div></div>
    <div class="rail-checkout" id="rail${key}Checkout" hidden></div>
    <div class="rail-tickets" id="rail${key}Tickets" hidden></div>
    <p class="mini rail-attrib">Live ${noun} times, platforms, delays and cancellations: Transitous (MOTIS) over open GTFS and GTFS-real-time feeds · © OpenStreetMap contributors. Operators and carriers are named on every service.${train ? ' City names and centres adapted from <a href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>).' : ''} Fares and tickets are sold inside Aiva only through an authorised distributor.</p>`;

    const el = {
      form: $('rail' + key + 'Form'), from: $('rail' + key + 'From'), to: $('rail' + key + 'To'),
      date: $('rail' + key + 'Date'), time: $('rail' + key + 'Time'), pax: $('rail' + key + 'Pax'), bike: $('rail' + key + 'Bike'),
      go: $('rail' + key + 'Go'), suggest: $('rail' + key + 'Suggest'), nearby: $('rail' + key + 'Nearby'),
      msg: $('rail' + key + 'Msg'), results: $('rail' + key + 'Results'), checkout: $('rail' + key + 'Checkout'),
      tickets: $('rail' + key + 'Tickets'), tag: $('rail' + key + 'Tag')
    };
    const st = { mode, key, el, from: null, to: null, active: '', timer: null, seq: 0, list: [], cursor: -1, data: null, selected: -1, busy: false };
    const activeMode = () => st.mode;
    const activeNoun = () => ({ tram: 'tram', metro: 'metro', urban: 'tram & metro', train: 'train' }[st.mode] || noun);
    const activeIcon = () => SVG[st.mode] || SVG.tram;
    if (!train) {
      el.form.querySelectorAll('[data-rail-submode]').forEach((btn) => {
        btn.style.cssText = 'border:1px solid #dbe1ee;background:#fff;border-radius:999px;padding:6px 12px;font:inherit;font-size:12.5px;font-weight:700;color:#22304d;cursor:pointer';
        if (btn.classList.contains('active')) { btn.style.background = '#e8f6ef'; btn.style.borderColor = '#1d7a6c'; btn.style.color = '#0d3f47'; }
        btn.addEventListener('click', () => {
          const next = btn.dataset.railSubmode;
          if (!next || st.mode === next) return;
          st.mode = next;
          el.form.querySelectorAll('[data-rail-submode]').forEach((b) => {
            const on = b.dataset.railSubmode === next;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
            b.style.background = on ? '#e8f6ef' : '#fff';
            b.style.borderColor = on ? '#1d7a6c' : '#dbe1ee';
            b.style.color = on ? '#0d3f47' : '#22304d';
          });
          el.go.innerHTML = `${SVG.search}Search ${activeNoun()}s`;
          st.from = st.to = null;
          changed();
        });
      });
    }
    st.el.date.value = today();
    st.el.time.value = soon();
    const seller = $('rail' + key + 'Seller');
    const { railPanel, results, link } = window.AivaTickets;

    /* Cancel or refund. A ticket bought in Aiva is refunded on the ticket itself, under My tickets, through the
       distributor that sold it. A ticket bought from a seller can only be refunded by that seller, so the card
       says where to go. Opening the card contacts nobody. */
    const refundBox = $('rail' + key + 'Refund');
    const supportLink = (ref, text = 'contact Aiva') => `<a href="mailto:chia@aivatrading.uk?subject=${encodeURIComponent(`${key} ticket refund ${ref || ''}`.trim())}">${esc(text)}</a>`;
    function refundHelp() {
      if (!refundBox) return;
      const open = refundBox.querySelector('.tk-refund-body')?.hidden === false;
      const mine = readTickets().some((t) => t.mode === mode && t.orderId);
      const inApp = mine ? `<h4>Bought in Aiva</h4><p>Choose <b>Request refund</b> on the ticket under My ${noun} tickets. Aiva shows what you get back before anything is cancelled.</p>
        <div class="tk-actions"><button type="button" data-rail-show-tickets>Show my ${noun} tickets</button></div>` : '';
      const body = train ? `${inApp}
        <h4>Bought on Trainline</h4>
        <ol><li>Open My Bookings on the Trainline website, or My Tickets in the Trainline app. No account? Use Manage booking in your confirmation email.</li>
          <li>Choose your journey, then Refund tickets.</li></ol>
        <h4>Bought from a train company, a station or another retailer</h4>
        <p>Ask the company you bought from: only the original retailer can refund a ticket.</p>
        <p>What you get back depends on the ticket. In Great Britain, if your train is delayed or cancelled and you decide not to travel, the retailer refunds your unused ticket with no fee. Advance tickets are otherwise non-refundable.</p>
        <div class="tk-actions">${link('https://support.thetrainline.com/hc/en-gb/articles/5118073689247-Refunding-a-UK-Train-Ticket', 'Trainline refund help')}${link('https://www.nationalrail.co.uk/help-and-assistance/compensation-and-refunds/', 'National Rail refund rules')}${supportLink('', 'Ask Aiva for help')}</div>`
        : `${inApp}<p>Tram tickets and passes are refunded by the operator or ticket app you bought them from. Use the network link above or the contact details on your ticket.</p>
        <div class="tk-actions">${supportLink('', 'Ask Aiva for help')}</div>`;
      refundBox.innerHTML = `<section class="tk-refund" aria-labelledby="rail${key}RefundTitle">
        <div class="tk-refund-head"><div><h3 id="rail${key}RefundTitle">Cancel or refund a ${noun} ticket</h3>
          <p>Plans changed? See how to get your money back.</p></div>
          <button type="button" class="tk-refund-open" aria-expanded="${open}" aria-controls="rail${key}RefundBody">${open ? 'Close' : 'Request a refund'}</button></div>
        <div class="tk-refund-body" id="rail${key}RefundBody"${open ? '' : ' hidden'}>${body}</div></section>`;
    }
    refundBox?.addEventListener('click', (e) => {
      const toggle = e.target.closest('.tk-refund-open');
      if (toggle) {
        const panel = refundBox.querySelector('.tk-refund-body'), open = panel.hidden;
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.textContent = open ? 'Close' : 'Request a refund';
      } else if (e.target.closest('[data-rail-show-tickets]') && !el.tickets.hidden) {
        el.tickets.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.tickets.querySelector('[data-rail-refund]')?.focus({ preventScroll: true });
      }
    });
    function routeNames() {
      const names = [el.from, el.to].map(input => {
        const value = input.value.trim();
        return places?.trainPlaces(value).exact?.name || value;
      });
      // Keep the city-pair seller link when its international terminals are
      // chosen explicitly. The actual timetable query keeps both selections.
      const route = names.map(n => n === 'London St Pancras International' ? 'London' : n === 'Paris Gare du Nord' ? 'Paris' : n);
      return route.includes('London') && route.includes('Paris') ? route : names;
    }
    function refresh(city = '') {
      railPanel(seller, activeMode(), ...routeNames(), [], city);
    }
    function changed(event) {
      st.version++;
      st.data = null;
      st.selected = -1;
      el.checkout.hidden = true;
      el.results.replaceChildren();
      const preserve = event && event.target !== el.from && event.target !== el.to;
      refresh(preserve ? seller.querySelector('select')?.value : '');
    }
    st.version = 0;
    refresh();
    el.form.addEventListener('input', changed);
    if (train) el.form.querySelector('.rail-examples').addEventListener('click', e => {
      const pair = examples[e.target.closest('[data-rail-example]')?.dataset.railExample];
      if (!pair || st.busy) return;
      [el.from.value, el.to.value] = pair;
      st.from = st.to = null;
      changed();
      el.form.requestSubmit();
    });

    const say = (text, kind) => {
      if (!text) { el.msg.hidden = true; el.msg.textContent = ''; return; }
      el.msg.hidden = false;
      el.msg.className = 'rail-msg' + (kind ? ' ' + kind : '');
      el.msg.textContent = text;
    };

    const setTag = (text, off) => { if (el.tag) { el.tag.innerHTML = `${SVG.live}${esc(text)}`; el.tag.classList.toggle('off', !!off); } };

    async function api(path, ms = 45000) {
      const res = await fetch(path, { signal: AbortSignal.timeout(ms) });
      let data = {};
      try { data = await res.json(); } catch { /* non-JSON reply */ }
      if (!res.ok) throw new Error(data.error || 'Aiva could not reach the rail service. Please try again.');
      return data;
    }

    const announcement = el.form.querySelector('.rail-announcement');
    function closeList() {
      clearTimeout(st.timer);
      ++st.seq;
      st.cursor = -1;
      st.list = [];
      el.suggest.hidden = true;
      announcement.textContent = '';
      for (const input of [el.from, el.to]) {
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
      }
    }

    async function remotePlaces(text) {
      const found = await api(`/api/rail/stations?q=${encodeURIComponent(text)}&mode=${activeMode()}&limit=8`, 12000);
      return [...(found.stations || []), ...(found.places || [])];
    }

    function showList(which, list, emptyMessage = '', keep = 0) {
      const input = el[which];
      st.active = which;
      st.list = list;
      if (!keep) input.closest('.rail-end').append(el.suggest);
      el.suggest.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      announcement.textContent = list.length ? `${list.length} suggestions for ${input.value}` : emptyMessage;
      const html = list.length ? list.slice(keep).map((s, offset) => {
        const i = keep + offset;
        const type = s.kind === 'city' ? 'City' : s.kind === 'station' ? 'Station' : 'Place';
        const country = places?.countryName(s.country) || s.country;
        const alias = s.alias && s.alias !== s.name ? s.alias : '';
        const detail = [s.correction ? 'Did you mean…' : '', alias, country].filter(Boolean).join(' · ');
        return `<button type="button" role="option" tabindex="-1" aria-selected="${i === st.cursor}" id="${el.suggest.id}-${i}" data-rail-pick="${i}">
          ${s.kind === 'station' ? SVG[mode] : SVG.pin}
          <span><bdi>${esc(s.name)}</bdi><small>${esc(detail || (type === 'Place' ? 'Address or place' : noun))}</small></span>
          <span class="rail-kind">${type}</span></button>`;
      }).join('') : `<div class="rail-none" role="option" aria-disabled="true">${esc(emptyMessage)}</div>`;
      // Append live matches without replacing the row under a finger or
      // disrupting keyboard focus and scroll position.
      if (keep) el.suggest.insertAdjacentHTML('beforeend', html);
      else { el.suggest.innerHTML = html; el.suggest.scrollTop = 0; }
    }

    async function suggestions(which) {
      closeList();
      const input = el[which], text = input.value.trim();
      if (text.length < 2 || document.activeElement !== input) return;
      const mine = st.seq;
      await ready;
      if (mine !== st.seq) return;
      const { local = [], query = text, exact } = places?.trainPlaces(text) || {};
      showList(which, local, 'Looking for stations and places…');
      st.timer = setTimeout(async () => {
        try {
          const rows = await remotePlaces(query);
          if (mine !== st.seq) return;
          const list = [...local];
          for (const s of rows) {
            if (exact && s.country && s.country !== exact.country) continue;
            if (list.some(p => p.name === s.name && p.kind === s.kind ||
              p.kind === 'station' && s.kind === 'station' && Math.hypot(p.lat - s.lat, p.lon - s.lon) < 0.002)) continue;
            list.push(s);
          }
          showList(which, list.slice(0, local.length + 8), 'No matches. Try a nearby town, station or full address.', local.length);
        } catch {
          if (mine === st.seq && !local.length) showList(which, [], 'Station lookup is unavailable. Try a city or search again.');
        }
      }, 240);
    }

    function pick(i) {
      const s = st.list[i], which = st.active;
      if (!s) return;
      closeList();
      st[which] = s;
      el[which].value = s.name;
      changed();
      if (s.kind === 'station') {
        say(`${s.name} selected${s.country ? ' · ' + s.country : ''}.`, 'ok');
        if (which === 'from') board(s);
      } else if (s.kind === 'city') {
        say(`${s.name}, ${places.countryName(s.country)} selected.`, 'ok');
      } else {
        say(`${s.name} selected. Aiva will include the walk to the nearest ${noun} station.`, 'ok');
      }
      if (which === 'from' && !el.to.value.trim()) el.to.focus();
    }

    el.suggest.addEventListener('mousedown', e => e.preventDefault());
    el.suggest.addEventListener('click', e => {
      const b = e.target.closest('[data-rail-pick]');
      if (b) pick(Number(b.dataset.railPick));
    });
    // Close on outside interaction, including a category change. Do not let a
    // late response for one field reopen the list after selecting another.
    document.addEventListener('click', e => {
      if (!el.suggest.contains(e.target) && e.target !== el.from && e.target !== el.to) closeList();
    });
    for (const which of ['from', 'to']) {
      const input = el[which];
      input.addEventListener('focus', () => suggestions(which));
      input.addEventListener('input', e => {
        st[which] = null;
        say('');
        if (e.isComposing) closeList();
        else suggestions(which);
      });
      input.addEventListener('compositionend', () => suggestions(which));
      input.addEventListener('keydown', e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape' || e.key === 'Tab') { closeList(); return; }
        if (e.key === 'Enter' && st.cursor >= 0) {
          e.preventDefault();
          pick(st.cursor);
          return;
        }
        if (e.key === 'Enter' && which === 'from' && !el.to.value.trim()) {
          e.preventDefault();
          el.to.focus();
          return;
        }
        if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        if (el.suggest.hidden) { suggestions(which); return; }
        if (!st.list.length) return;
        const n = st.list.length;
        st.cursor = e.key === 'ArrowDown' ? (st.cursor + 1) % n : st.cursor <= 0 ? n - 1 : st.cursor - 1;
        for (const option of el.suggest.querySelectorAll('[data-rail-pick]')) {
          const active = Number(option.dataset.railPick) === st.cursor;
          option.setAttribute('aria-selected', String(active));
          if (active) {
            input.setAttribute('aria-activedescendant', option.id);
            option.scrollIntoView({ block: 'nearest' });
          }
        }
      });
    }

    body.querySelector('[data-rail-swap]').addEventListener('click', () => {
      closeList();
      const a = st.from, b = st.to, at = el.from.value, bt = el.to.value;
      st.from = b; st.to = a; el.from.value = bt; el.to.value = at;
      changed();
      say('Starting point and destination swapped.');
    });

    body.querySelector('[data-rail-geo]').addEventListener('click', () => {
      closeList();
      if (!navigator.geolocation) { say('This device cannot share its location. Type a station, hotel or address instead.', 'err'); return; }
      say('Finding the nearest ' + noun + ' stations…');
      navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
          const { latitude: lat, longitude: lon } = pos.coords;
          const d = await api(`/api/rail/stations?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&radius=${activeMode() === 'train' ? 6000 : 5000}&mode=${activeMode()}&limit=5`);
          const list = d.stations || [];
          if (!list.length) { say(`No ${activeNoun()} station was found within a few kilometres. Search by station name instead.`, 'err'); return; }
          st.from = list[0];
          el.from.value = list[0].name;
          changed();
          el.nearby.hidden = false;
          el.nearby.innerHTML = list.map((s, i) => `<button type="button" data-rail-near="${i}">${activeIcon()}${esc(s.name)}${s.distance != null ? ' · ' + dist(s.distance) : ''}</button>`).join('');
          st.near = list;
          say(`Nearest ${activeNoun()} station: ${list[0].name}${list[0].distance != null ? ', ' + dist(list[0].distance) + ' away' : ''}.`, 'ok');
          board(list[0]);
        } catch (err) { say(err.message, 'err'); }
      }, () => say('Location permission was refused. Type a station, hotel or address instead.', 'err'), { timeout: 12000, maximumAge: 60000 });
    });

    el.nearby.addEventListener('click', (e) => {
      const bb = e.target.closest('[data-rail-board]');
      if (bb) {
        const s = st.boardStops?.[Number(bb.dataset.railBoard)];
        if (s) board(s, { keepResults: true });
        return;
      }
      const b = e.target.closest('[data-rail-near]');
      if (!b) return;
      const s = st.near?.[Number(b.dataset.railNear)];
      if (!s) return;
      st.from = s;
      el.from.value = s.name;
      changed();
      say(`${s.name} selected as your starting station.`, 'ok');
      board(s);
    });

    async function board(station, { keepResults = false } = {}) {
      if (station?.kind !== 'station' && !station?.id) return;
      try {
        let id = station.id;
        if (!id && places) {
          const rows = await remotePlaces(station.name);
          if (!keepResults && st.from !== station) return;
          id = rows.find(s => s.kind === 'station' && places.railText(s.name) === places.railText(station.name)
            && Math.hypot(s.lat - station.lat, s.lon - station.lon) < 0.01)?.id;
        }
        if (!id) return;
        const d = await api(`/api/rail/departures?stopId=${encodeURIComponent(id)}&mode=${activeMode()}&n=8`, 25000);
        if (!keepResults && st.from !== station) return;
        const rows = d.departures || [];
        el.results.querySelector('.rail-board')?.remove();
        if (!rows.length) {
          if (keepResults) say(`No upcoming ${activeNoun()} departures at ${d.stop?.name || station.name}.`, '');
          return;
        }
        setTag(d.live ? 'Live now' : 'Live board');
        const strip = document.createElement('div');
        strip.className = 'rail-board';
        strip.innerHTML = `<h4>${activeIcon()}Departures now · ${esc(d.stop?.name || station.name)}${d.live ? ' · live' : ''}</h4>` + rows.slice(0, 5).map((r) => `<div class="rail-board-row"><b>${esc(r.minutes === 0 ? 'now' : r.minutes + ' min')}</b>
          <span>${esc(r.line)} → ${esc(r.direction)}${r.platform ? ' · plat. ' + esc(r.platform) : ''}${r.operator ? ' · ' + esc(r.operator) : ''}</span>
          <span class="${r.cancelled ? 'cancelled' : r.delay > 0 ? 'late' : ''}">${r.cancelled ? 'Cancelled' : r.delay > 0 ? '+' + r.delay + ' min' : r.realtime ? 'on time' : 'timetabled'}</span></div>`).join('');
        el.results.prepend(strip);
      } catch { /* the board is an extra: its failure must not disturb the search */ }
    }

    async function resolve(which, version) {
      const input = which === 'from' ? el.from : el.to;
      const chosen = st[which];
      if (chosen && input.value.trim() === chosen.name) return chosen;
      const text = input.value.trim();
      if (text.length < 2) throw new Error(which === 'from' ? 'Enter where you are travelling from.' : 'Enter where you are travelling to.');
      const lookup = places?.trainPlaces(text);
      let best = lookup?.exact;
      if (!best) {
        const typo = lookup?.local.find(s => s.correction);
        const list = await remotePlaces(lookup?.query || text).catch(err => {
          if (typo) return [];
          throw err;
        });
        const exact = places && list.find(s => places.railText(s.name) === places.railText(text));
        if (typo && !exact) {
          const error = new Error(`Did you mean ${typo.name}? Choose the city under ${which === 'from' ? 'From' : 'To'}, or add a country.`);
          error.suggestionField = which;
          throw error;
        }
        best = exact || list[0];
      }
      if (!best) throw new Error(`Aiva could not find “${text}”. Try a city, station, hotel or address.`);
      if (version !== st.version) return;
      st[which] = best;
      input.value = best.name;
      return best;
    }

    el.form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (st.busy) return;
      closeList();
      const version = ++st.version;
      st.busy = true;
      el.checkout.hidden = true;
      st.selected = -1;
      st.data = null;
      el.results.replaceChildren();
      st.requested = routeNames();
      st.city = seller.querySelector('select')?.value || '';
      railPanel(seller, activeMode(), ...st.requested, [], st.city);
      el.go.disabled = true;
      say('Finding live ' + activeNoun() + ' journeys…');
      try {
        await ready;
        if (version !== st.version) return;
        st.requested = routeNames();
        const [a, b] = await Promise.all([resolve('from', version), resolve('to', version)]);
        if (version !== st.version) return;
        const from = places?.trainPoint(a, b) || a, to = places?.trainPoint(b, a) || b;
        st.points = [from, to];
        if (from.lat === to.lat && from.lon === to.lon && from.name === to.name) throw new Error('Choose two different cities or stations.');
        const date = el.date.value || today(), time = el.time.value || soon();
        const at = new Date(`${date}T${time}:00`);
        if (!Number.isFinite(at.getTime())) throw new Error('Choose a travel date and time.');
        const qs = new URLSearchParams({
          from: `${from.lat},${from.lon}`, to: `${to.lat},${to.lon}`, mode: activeMode(),
          fromName: from.name, toName: to.name, pax: el.pax.value, time: at.toISOString()
        });
        if ($('rail' + key + 'When').value === 'arrive') qs.set('arriveBy', '1');
        if (el.bike?.checked) qs.set('bike', '1');
        st.qs = qs;
        const d = await api('/api/rail/search?' + qs, 60000);
        if (version !== st.version) return;
        st.data = d;
        render();
        say(el.bike?.checked ? 'Showing only journeys where every operator publishes that bikes are allowed. Space can be limited and some operators need a bike reservation: check with the operator before you travel.' : '');
      } catch (err) {
        if (version !== st.version) return;
        say(err.message, 'err');
        if (err.suggestionField) {
          const input = el[err.suggestionField];
          if (input === document.activeElement) suggestions(err.suggestionField);
          else input.focus();
        }
      } finally {
        if (version !== st.version) say('');
        st.busy = false;
        el.go.disabled = false;
      }
    });

    function fareFor(it) {
      if (it.cancelled || !st.data?.sales?.available) return null;
      const fare = (st.data?.sales?.fares || []).find((f) => f.itineraryId === it.id);
      return fare && Number.isFinite(fare.amount) && fare.amount >= 0 && /^[A-Z]{3}$/.test(fare.currency) ? fare : null;
    }

    function legRow(l) {
      if (l.kind === 'walk') {
        return `<div class="rail-leg">${SVG.walk}<span>Walk ${l.minutes} min${l.distance ? ' · ' + dist(l.distance) : ''}<small>${esc(l.from)} → ${esc(l.to)}</small></span></div>`;
      }
      const meta = [l.operator, l.stops ? `${l.stops} stop${l.stops > 1 ? 's' : ''}` : '', l.platform ? `Platform ${l.platform}` : '', l.cancelled ? 'Cancelled' : l.realtime ? 'live' : 'timetabled', l.bikes ? '🚲 Bikes allowed' : '🚲 Bike carriage not published by the operator'].filter(Boolean).map(esc).join(' · ');
      return `<div class="rail-leg">${SVG[l.kind] || SVG.train}<span><b>${esc(l.line || l.operator || (l.kind === 'tram' ? 'Tram' : 'Train'))}</b>${l.direction ? ' → ' + esc(l.direction) : ''}${l.departure ? ' · ' + esc(l.departure) : ''}${l.arrival ? '–' + esc(l.arrival) : ''}<small>${esc(l.from)} → ${esc(l.to)}${meta ? ' · ' + meta : ''}</small></span></div>`;
    }

    function tripHTML(it, i, best) {
      const ride = it.legs.filter((l) => l.kind !== 'walk');
      const first = it.legs[0] || {}, last = it.legs[it.legs.length - 1] || {};
      const fare = fareFor(it);
      const changes = it.transfers === 0 ? 'Direct' : `${it.transfers} change${it.transfers > 1 ? 's' : ''}`;
      const badges = [`<span class="rail-badge">${esc(changes)}</span>`,
        it.realtime ? '<span class="rail-badge live">Live times</span>' : '<span class="rail-badge">Timetabled</span>',
        fare && best ? '<span class="rail-badge cheap">Cheapest</span>' : '',
        it.cancelled ? '<span class="rail-badge cancel">Part cancelled</span>' : '',
        ride.length && ride.every((l) => l.bikes) ? '<span class="rail-badge">🚲 Bikes allowed</span>' : ''].filter(Boolean).join('');
      return `<div class="rail-trip${best ? ' best' : ''}">
        <div>
          <div class="rail-trip-head"><span class="times">${esc(first.departure || '')} → ${esc(last.arrival || '')}</span>
            <span class="dur">${dur(it.minutes)}</span>${badges}</div>
          <div class="mini" style="margin-top:3px">${esc(ride.map((l) => l.line || l.operator || (l.kind === 'tram' ? 'Tram' : 'Train')).join(' · '))}${first.tzFrom && last.tzTo && first.tzFrom !== last.tzTo ? ' · local time at each stop' : ''}</div>
          ${it.legs.filter((l) => l.kind !== 'walk' || l.minutes >= 2).map(legRow).join('')}
        </div>
        <div class="rail-side">
          ${fare ? `<div class="rail-price">${money(fare.amount, fare.currency)}<small>${esc(fare.description || 'per traveller')}</small></div>` : '<div class="rail-nofare">Check fare with seller</div>'}
          <button type="button" class="rail-select" data-rail-trip="${i}" ${it.cancelled ? 'disabled' : ''}>${it.cancelled ? 'Cancelled' : fare?.payment?.sessionId ? 'Continue' : 'Ticket options'}</button>
        </div>
      </div>`;
    }

    function render() {
      const d = st.data, list = d.itineraries || [];
      const version = st.version;
      const currentMode = d.mode || activeMode();
      railPanel(seller, currentMode, ...st.requested, list.flatMap(it => it.legs), st.city);
      const stops = [...(d.stations?.from || []), ...(d.stations?.to || [])].filter((s, idx, arr) => s.id && arr.findIndex(x => x.id === s.id) === idx).slice(0, 6);
      if (stops.length) {
        st.boardStops = stops;
        el.nearby.hidden = false;
        el.nearby.innerHTML = stops.map((s, i) => `<button type="button" data-rail-board="${i}">${SVG[s.modes?.[0]] || activeIcon()}${esc(s.name)}${s.distance != null ? ' · ' + dist(s.distance) : ''}</button>`).join('');
      }
      const fromName = st.points?.[0].name || st.from?.name || d.stations?.from?.[0]?.name || 'your starting point';
      const toName = st.points?.[1].name || st.to?.name || d.stations?.to?.[0]?.name || 'your destination';
      setTag(list.some((i) => i.realtime) ? 'Live times' : 'Live timetables', false);
      if (!list.length) {
        const alt = d.coverage?.suggest || '', altName = alt === 'metro' ? 'Aiva Metro' : alt === 'tram' ? 'Aiva Tram' : '';
        el.results.innerHTML = `<div class="rail-summary"><span>${esc(fromName)} → ${esc(toName)}</span></div><div class="empty">${esc(d.note || 'No journey was found.')}${altName && st.qs ? `<div style="margin-top:10px"><button type="button" class="rail-go" data-rail-alt="${esc(alt)}">Search ${esc(altName)} instead</button></div>` : ''}</div>`;
        const altBtn = el.results.querySelector('[data-rail-alt]');
        if (altBtn) altBtn.onclick = async () => {
          altBtn.disabled = true; altBtn.textContent = `Finding ${alt} journeys…`;
          try {
            const q = new URLSearchParams(st.qs); q.set('mode', alt);
            const data = await api('/api/rail/search?' + q, 60000);
            if (version !== st.version) return;
            st.data = data;
            render();
          } catch (err) { altBtn.disabled = false; altBtn.textContent = err.message; }
        };
        return;
      }
      el.results.innerHTML = `<div class="rail-summary"><span><b>${esc(fromName)} → ${esc(toName)}</b> · ${esc(dayLabel(list[0].departs))}</span>
        <span>${d.live ? 'Live updates' : 'Scheduled times'}</span></div>
        <div data-rail-list></div><p class="mini rail-attrib">${esc(d.source || '')}</p>`;
      const rows = list.map((it, index) => ({
        index, fare: fareFor(it), direct: it.transfers === 0, minutes: it.minutes,
        time: Date.parse(it.departs), clock: it.legs[0]?.departure, operators: it.legs.map(l => l.operator)
      }));
      results(el.results.querySelector('[data-rail-list]'), rows, (i, low) => tripHTML(list[i], i, low));
    }

    function ticketOptions(it, fare) {
      st.selected = -1;
      el.checkout.hidden = false;
      el.checkout.innerHTML = `<div class="rail-checkout-head">
        <h4>Ticket options · ${esc(dayLabel(it.departs))}</h4>
        <button type="button" class="rail-close" data-rail-close aria-label="Close ticket options">${SVG.close}</button></div>
        <div class="rail-checkout-body">${it.legs.map(legRow).join('')}
        ${fare ? `<p>${esc(money(fare.amount, fare.currency))} · ${esc(fare.description)} ${esc(fare.conditions)}</p>` : ''}
        <div data-options></div></div>`;
      railPanel(el.checkout.querySelector('[data-options]'), st.data.mode || mode, ...st.requested, it.legs, seller.querySelector('select')?.value);
      el.checkout.scrollIntoView({ block: 'start' });
    }

    el.results.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rail-trip]');
      if (b) openCheckout(Number(b.dataset.railTrip));
    });

    /* The methods shown are the ones the distributor reports for this fare, so the checkout never advertises a
       wallet the payment session cannot take. Without a card-capable session there is no payment block at all. */
    function payBadges(fare) {
      const methods = Array.isArray(fare?.payment?.methods) && fare.payment.methods.length ? fare.payment.methods : ['card'];
      const out = [];
      if (methods.includes('card')) out.push({ label: 'Visa', wallet: false }, { label: 'Mastercard', wallet: false });
      if (methods.includes('apple_pay')) out.push({ label: 'Apple Pay', wallet: true });
      if (methods.includes('google_pay')) out.push({ label: 'Google Pay', wallet: true });
      return out;
    }

    function openCheckout(i) {
      const it = st.data?.itineraries?.[i];
      if (!it || it.cancelled) return;
      const fare = fareFor(it);
      if (!fare?.payment?.sessionId) return ticketOptions(it, fare);
      const ride = it.legs.filter((l) => l.kind !== 'walk');
      const sales = st.data.sales || {};
      const from = ride[0]?.from || st.from?.name || '';
      const to = ride[ride.length - 1]?.to || st.to?.name || '';
      const changes = it.transfers === 0 ? 'Direct' : it.transfers + ' change' + (it.transfers > 1 ? 's' : '');
      /* Badges describe what can actually be paid with, so they appear only when this fare has a live payment
         session. A fare without one shows the disabled button and no method claims. */
      const methods = fare?.payment?.sessionId ? payBadges(fare) : [];
      st.selected = i;
      el.checkout.hidden = false;
      el.checkout.innerHTML = `<div class="rail-checkout-head">
          <span class="rail-mark" aria-hidden="true">${SVG[mode]}</span>
          <div><h4>${mode === 'tram' ? 'Aiva Tram' : 'Aiva Train'} checkout</h4><p>${esc(changes)} · ${dur(it.minutes)}</p></div>
          <button type="button" class="rail-close" data-rail-close aria-label="Close checkout">${SVG.close}</button>
        </div>
        <div class="rail-trip-summary">
          <div class="rail-route"><b>${esc(from)}</b><span aria-hidden="true">→</span><b>${esc(to)}</b></div>
          <p class="mini">${esc(dayLabel(it.departs))} · ${esc(ride[0]?.departure || '')}–${esc(ride[ride.length - 1]?.arrival || '')} · ${esc(changes)}</p>
        </div>
        <div class="rail-checkout-body">
          ${it.legs.filter((l) => l.kind !== 'walk').map(legRow).join('')}
          ${fare ? `
            <section class="rail-checkout-section">
              <h5>Traveller</h5>
              <div class="rail-pax">
                <label>First name<input id="railPaxFirst" autocomplete="given-name" maxlength="40"></label>
                <label>Last name<input id="railPaxLast" autocomplete="family-name" maxlength="40"></label>
                <label>Email for the ticket<input id="railPaxEmail" type="email" inputmode="email" autocomplete="email" maxlength="190"></label>
              </div>
            </section>
            <section class="rail-checkout-section">
              <h5>Fare</h5>
              <div class="rail-note"><b>${money(fare.amount, fare.currency)}</b> ${esc(fare.description || '')}${fare.refundable ? ' · refundable' : ' · non-refundable'}${fare.conditions ? '<br>' + esc(fare.conditions) : ''}</div>
              ${methods.length ? `<div class="rail-pm-row">${methods.map((m) => `<span class="rail-pm${m.wallet ? ' wallet' : ''}">${esc(m.label)}</span>`).join('')}</div>` : ''}
              <p class="rail-secure">Card and wallet details are entered in the distributor’s secure payment session inside Aiva. Aiva never sees or stores card details.</p>
            </section>`
          : `<div class="rail-note warn"><b>No fare to sell on this journey.</b> ${esc(sales.reason || 'Aiva needs an authorised rail distributor before it can quote or sell this ticket.')} Nothing has been charged and no seat is held.</div>`}
        </div>
        <div class="rail-paybar">
          ${fare ? `<div class="rail-total-row"><span>Total</span><b class="rail-total">${money(fare.amount, fare.currency)}</b></div>
            <button type="button" class="rail-pay" data-rail-pay ${fare.payment?.sessionId ? '' : 'disabled'}>${fare.payment?.sessionId ? 'Pay ' + money(fare.amount, fare.currency) : 'Payment session unavailable'}</button>
            ${fare.payment?.sessionId ? '' : '<p class="mini" style="margin:0">The distributor did not return a payment session for this fare, so no payment can be taken. Nothing has been charged.</p>'}`
          : '<button type="button" class="rail-pay" disabled>Ticket sales not enabled</button>'}
        </div>`;
      el.checkout.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    el.checkout.addEventListener('click', async (e) => {
      if (e.target.closest('[data-rail-close]')) { el.checkout.hidden = true; return; }
      const pay = e.target.closest('[data-rail-pay]');
      if (!pay) return;
      const it = st.data?.itineraries?.[st.selected];
      const fare = it && fareFor(it);
      if (!fare?.payment?.sessionId) return;
      const first = $('railPaxFirst').value.trim(), last = $('railPaxLast').value.trim(), mail = $('railPaxEmail').value.trim();
      if (!first || !last || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { say('Enter each traveller’s first name, last name and email.', 'err'); return; }
      pay.disabled = true;
      say('Opening the secure payment session…');
      try {
        const token = await payWithDistributor(fare);
        const d = await apiOrder({ action: 'order', quoteId: fare.quoteId, paymentToken: token, passengers: [{ firstName: first, lastName: last, email: mail }] });
        const ticket = { ...d, mode, email: mail, savedAt: new Date().toISOString(), summary: `${it.legs[0]?.from || ''} → ${it.legs[it.legs.length - 1]?.to || ''}`, leg: it.legs.find((l) => l.kind !== 'walk')?.line || '', departs: it.departs };
        const list = readTickets();
        list.unshift(ticket);
        writeTickets(list);
        el.checkout.hidden = true;
        renderTickets();
        if (issuedPayload(d)) {
          say(d.testMode ? 'Test ticket issued by the distributor. No real ticket was sold.' : 'Ticket confirmed. Your digital ticket is below.', 'ok');
        } else {
          say('Order reference saved. A travel ticket is unavailable. Contact Aiva before paying again.', 'err');
        }
        el.tickets.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) {
        say(err.message, 'err');
      } finally { pay.disabled = false; }
    });

    async function apiOrder(body, fallback = 'We could not verify the ticket. Contact Aiva before paying again.') {
      let res;
      try {
        res = await fetch('/api/rail/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000) });
      } catch { throw new Error(fallback); }
      let data = {};
      try { data = await res.json(); } catch { /* non-JSON reply */ }
      if (!res.ok) throw new Error(data.error || fallback);
      return data;
    }

    /* The distributor's payment session (card, Apple Pay, Google Pay) is loaded inside Aiva. It is only ever
       reached with a real quote from the connected distributor, and it returns a single-use payment token. */
    async function payWithDistributor(fare) {
      const sdkUrl = fare.payment?.sdkUrl;
      if (sdkUrl && !document.querySelector(`script[data-aiva-rail-sdk="${sdkUrl}"]`)) {
        await new Promise((ok, no) => {
          const s = document.createElement('script');
          s.src = sdkUrl; s.async = true; s.dataset.aivaRailSdk = sdkUrl;
          s.onload = ok; s.onerror = () => no(new Error('The distributor’s payment session could not be loaded. Nothing has been charged.'));
          document.head.appendChild(s);
        });
      }
      if (typeof window.AivaRailPayments?.confirm !== 'function') {
        throw new Error('The distributor’s payment session is not ready. Nothing has been charged.');
      }
      const out = await window.AivaRailPayments.confirm({ sessionId: fare.payment.sessionId, amount: fare.amount, currency: fare.currency, quoteId: fare.quoteId });
      if (!out?.paymentToken) throw new Error('Payment was not completed. Nothing has been charged.');
      return out.paymentToken;
    }

    function issuedPayload(order) {
      const issued = ['ISSUED', 'TICKETED', 'CONFIRMED'].includes(String(order.status || '').toUpperCase());
      return issued && (order.ticket?.qrPayload || order.ticket?.barcode) || '';
    }

    /* A refunded ticket, or one whose refund is on its way, is cancelled: its barcode is no longer shown. */
    const cancelled = (t) => ['REFUNDED', 'REFUND_PENDING'].includes(t.refund?.status);
    function renderTickets() {
      const list = readTickets().filter((t) => t.mode === mode);
      refundHelp();
      if (!list.length) { el.tickets.hidden = true; return; }
      el.tickets.hidden = false;
      el.tickets.innerHTML = `<h4>${SVG.ticket}My ${noun} tickets</h4>` + list.map((t) => {
        const payload = cancelled(t) ? '' : issuedPayload(t);
        const qr = payload ? qrSVG(payload) : '';
        return `<div class="rail-ticket">${qr ? '<div class="qr">' + qr + '</div>' : ''}<div>
          <b>${esc(t.from || '')} → ${esc(t.to || '')}</b>
          <small>${esc(t.operator || '')}${t.leg ? ' · ' + esc(t.leg) : ''} · ${esc(t.depart || '')}${t.arrive ? '–' + esc(t.arrive) : ''}</small>
          <small>Order reference <span class="pnr">${esc(payload ? (t.pnr || t.orderId || '') : (t.orderId || t.pnr || ''))}</span>${t.fare?.amount != null ? ' · ' + money(t.fare.amount, t.fare.currency) : ''}</small>
          ${payload || cancelled(t) ? '' : '<small>Ticket unavailable · Distributor status: ' + esc(t.status || 'Unknown') + '</small>'}
          ${t.testMode ? '<small>Test booking — not a valid travel ticket.</small>' : ''}
          ${refundRow(t)}
        </div></div>`;
      }).join('');
    }

    /* Refund state on each ticket. Only the device that bought a ticket holds its refund token; any other ticket
       is refunded through Aiva support. */
    function refundRow(t) {
      const r = t.refund || {}, ref = t.orderId || t.pnr || '';
      const back = r.amount != null && r.currency ? esc(money(r.amount, r.currency)) : '';
      const reference = r.reference ? ` · refund reference ${esc(r.reference)}` : '';
      if (r.status === 'REFUNDED') return `<p class="rail-refund-state ok">Ticket cancelled · ${back ? back + ' refunded' : 'refunded'}${reference}</p>`;
      if (r.status === 'REFUND_PENDING') return `<p class="rail-refund-state ok">Ticket cancelled · refund${back ? ' of ' + back : ''} on its way${reference}</p>`;
      const note = r.status === 'REJECTED' ? `<p class="rail-refund-state">Refund declined${r.reason ? ': ' + esc(r.reason) : ''}. Your ticket is still valid.</p>`
        : r.status === 'UNKNOWN' ? `<p class="rail-refund-state warn">The distributor did not confirm your last refund request. Please ${supportLink(ref)} before you travel or ask again.</p>` : '';
      if (!t.orderId || !t.refundToken || !t.email) return `${note}<p class="rail-refund-state">To cancel or refund this ticket, ${supportLink(ref)} with order reference ${esc(ref)}.</p>`;
      return `${note}<div class="rail-refund-row"><button type="button" class="rail-refund-btn" data-rail-refund="${esc(t.orderId)}">Request refund</button></div>
        <div class="rail-refund" hidden></div>`;
    }

    const quotes = new Map();
    const ticketOf = (orderId) => readTickets().find((t) => t.mode === mode && t.orderId === orderId);
    const until = (iso) => {
      const t = Date.parse(iso);
      return Number.isFinite(t) ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    };
    function saveRefund(orderId, refund) {
      const list = readTickets(), t = list.find((x) => x.mode === mode && x.orderId === orderId);
      if (!t) return;
      t.refund = refund;
      writeTickets(list);
    }

    /* Step 1: ask the distributor what this ticket refunds. Nothing is cancelled. */
    async function checkRefund(button) {
      const orderId = button.dataset.railRefund, t = ticketOf(orderId);
      const panel = button.closest('.rail-ticket')?.querySelector('.rail-refund');
      if (!t || !panel) return;
      button.disabled = true;
      panel.hidden = false;
      panel.innerHTML = '<p class="rail-note" role="status">Checking what this ticket refunds. Nothing is cancelled yet…</p>';
      try {
        const q = await apiOrder({ action: 'refundQuote', orderId, email: t.email, token: t.refundToken }, 'Aiva could not check the refund. Nothing was changed.');
        if (!q.refundable) {
          quotes.delete(orderId);
          panel.innerHTML = `<div class="rail-note warn" role="status"><b>${q.unconfirmed ? 'The distributor did not confirm a refund amount.' : 'This ticket cannot be refunded under its fare conditions.'}</b>
            ${q.conditions ? '<br>' + esc(q.conditions) : ''}<br>Nothing was changed and your ticket is still valid. If your ${noun} was cancelled or delayed, ${supportLink(orderId)}.</div>`;
          return;
        }
        quotes.set(orderId, q);
        const back = esc(money(q.amount, q.currency));
        panel.innerHTML = `<div class="rail-note" role="status"><b>You get back ${back}</b>${q.fee ? ' · fee ' + esc(money(q.fee, q.currency)) : ''}${q.provider ? ' · refunded by ' + esc(q.provider) : ''}
          ${q.conditions ? '<br>' + esc(q.conditions) : ''}${until(q.expires) ? '<br>This refund offer is valid until ' + esc(until(q.expires)) + '.' : ''}
          <br>Confirming cancels the ticket. It cannot be used after that.</div>
          <div class="rail-refund-row"><button type="button" class="rail-refund-confirm" data-rail-refund-confirm="${esc(orderId)}">Cancel ticket and refund ${back}</button>
            <button type="button" class="rail-refund-keep" data-rail-refund-keep>Keep my ticket</button></div>
          <p class="rail-refund-state warn" role="alert" data-refund-error hidden></p>`;
      } catch (err) {
        panel.innerHTML = `<div class="rail-note warn" role="status">${esc(err.message)}</div>`;
      } finally { button.disabled = false; }
    }

    /* Step 2: only after the traveller confirms the quoted amount. */
    async function confirmRefund(button) {
      const orderId = button.dataset.railRefundConfirm, t = ticketOf(orderId), q = quotes.get(orderId);
      const panel = button.closest('.rail-refund');
      if (!t || !q?.quoteId || !panel) return;
      const label = button.textContent;
      panel.querySelector('[data-refund-error]')?.setAttribute('hidden', '');
      panel.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      button.textContent = 'Cancelling your ticket…';
      try {
        const r = await apiOrder({ action: 'refund', orderId, email: t.email, token: t.refundToken, quoteId: q.quoteId },
          'Aiva could not confirm the refund. Check your ticket before trying again.');
        const amount = r.amount ?? q.amount, currency = r.currency || q.currency;
        saveRefund(orderId, { status: r.status || 'UNKNOWN', amount, currency, reference: r.reference || '', reason: r.reason || '', at: new Date().toISOString() });
        quotes.delete(orderId);
        renderTickets();
        const back = amount != null && currency ? money(amount, currency) : '';
        if (r.status === 'REFUNDED') say(`Refund confirmed${back ? ': ' + back : ''}. Your ticket is cancelled.`, 'ok');
        else if (r.status === 'REFUND_PENDING') say(`Refund requested${back ? ' (' + back + ')' : ''}. Your ticket is cancelled and the money is on its way.`, 'ok');
        else if (r.status === 'REJECTED') say(`The refund was declined${r.reason ? ': ' + r.reason : ''}. Your ticket is still valid.`, 'err');
        else say('The distributor did not confirm the refund. Contact Aiva before you travel or ask again.', 'err');
      } catch (err) {
        panel.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        button.textContent = label;
        const slot = panel.querySelector('[data-refund-error]');
        if (slot) { slot.textContent = err.message; slot.hidden = false; }
      }
    }

    el.tickets.addEventListener('click', (e) => {
      const ask = e.target.closest('[data-rail-refund]'), yes = e.target.closest('[data-rail-refund-confirm]');
      if (ask) checkRefund(ask);
      else if (yes) confirmRefund(yes);
      else if (e.target.closest('[data-rail-refund-keep]')) {
        const panel = e.target.closest('.rail-refund');
        panel.hidden = true;
        panel.replaceChildren();
      }
    });

    /* QR codes are drawn locally from the distributor's ticket payload (never fetched from a third-party
       image service), so a ticket still opens without a connection once it is on the device. */
    function qrSVG(payload) {
      try {
        if (typeof window.qrcode !== 'function') return `<span class="mini">${esc(String(payload || '').slice(0, 24))}</span>`;
        const qr = window.qrcode(0, 'M');
        qr.addData(String(payload).slice(0, 500));
        qr.make();
        return qr.createSvgTag({ cellSize: 3, margin: 1, scalable: true });
      } catch {
        return `<span class="mini">${esc(String(payload || '').slice(0, 24))}</span>`;
      }
    }

    renderTickets();
    return st;
  }

  function start() {
    if (!$('asRailTrain') && !$('asRailTram')) return;
    style();
    mount('train');
    mount('tram');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
