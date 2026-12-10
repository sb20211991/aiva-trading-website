/* Aiva eSIM: compare and buy travel eSIMs for 200+ destinations, install with a QR code, and follow data use in
   My eSIMs. Packages, prices and availability come only from providers connected through their reseller APIs
   (/api/esim). Other providers open on their own site in this tab. Purchases are paid with Stripe and fulfilled by
   the provider; nothing is shown that cannot really be bought. */
(() => {
  const panel = document.getElementById('esim'); if (!panel) return;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k, d) { try { const v = localStorage.getItem('aiva-esim-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('aiva-esim-' + k, JSON.stringify(v)); } catch {} } };
  const get = async (u, o = {}) => { const r = await fetch(u, { signal: AbortSignal.timeout(30000), ...o }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`); return d; };
  const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
  const fx = (n) => (typeof window.aivaFxSuffix === 'function' ? window.aivaFxSuffix(n, 'GBP') : '');
  const fmtData = (mb, unl) => (unl ? 'Unlimited' : mb == null ? '–' : mb >= 1024 ? `${+(mb / 1024).toFixed(mb % 1024 ? 1 : 0)} GB` : `${mb} MB`);
  const E = { status: null, countries: [], country: store.get('country', ''), scope: 'local', data: null, f: { provider: '', sort: 'price', data: '', days: '', g5: false, calls: false, sms: false, hotspot: false, topup: false }, mine: store.get('mine', []) };

  const CSS = `.es-wrap .card{margin-bottom:14px}.es-hero{border-radius:20px;padding:20px;color:#fff;background:linear-gradient(125deg,#0b1734,#284a7e)}.es-hero h2{margin:4px 0 6px}.es-hero p{color:#d5def0;margin:0}
  .es-search{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;margin-top:14px}.es-search input{border:0;border-radius:12px;padding:13px;font-size:16px;min-width:0}
  .es-scope{display:flex;gap:6px;margin:12px 0 0;flex-wrap:wrap}.es-scope button{border:0;border-radius:99px;padding:8px 14px;font-weight:750;min-height:40px;background:#ffffff26;color:#fff}.es-scope button[aria-pressed=true]{background:#fff;color:#0b1734}
  .es-filters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.es-filters select{width:100%;border:1px solid #dbe1eb;border-radius:10px;padding:9px;min-height:42px;background:#fff}
  .es-checks{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.es-checks label{border:1px solid #dbe1eb;border-radius:99px;padding:7px 11px;font-size:13px;font-weight:700;display:flex;gap:6px;align-items:center;min-height:38px}
  .es-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}.es-pk{border:1px solid #e3e8f0;border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:6px;background:#fff}
  .es-pk .big{font-size:22px;font-weight:900}.es-pk .price{font-size:20px;font-weight:900;color:#0b1734}.es-tags{display:flex;gap:4px;flex-wrap:wrap}.es-tags span{font-size:11px;font-weight:800;border-radius:99px;padding:3px 8px;background:#eef3ff;color:#2a3f7a}
  .es-prov{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid #eef1f5}.es-prov small{color:#627089;display:block}
  .es-ok{color:#12805d;font-weight:800}.es-qr svg{width:220px;height:220px;max-width:100%}.es-mono{font-family:ui-monospace,Menlo,monospace;font-size:12px;word-break:break-all;background:#f3f5f9;border-radius:8px;padding:8px}
  .es-bar{height:8px;border-radius:8px;background:#e8ebf0;overflow:hidden}.es-bar i{display:block;height:100%;background:#2f7bf6}
  .es-dlg{position:fixed;inset:0;background:#0b17345c;z-index:80;display:flex;align-items:flex-end;justify-content:center}.es-dlg[hidden]{display:none}.es-sheet{background:#fff;border-radius:18px 18px 0 0;max-width:620px;width:100%;max-height:92vh;overflow:auto;padding:16px 16px calc(16px + env(safe-area-inset-bottom))}
  @media(min-width:700px){.es-dlg{align-items:center}.es-sheet{border-radius:18px}}@media(max-width:700px){.es-filters{grid-template-columns:repeat(2,minmax(0,1fr))}}
  .es-adm table{width:100%;border-collapse:collapse;font-size:13px}.es-adm td,.es-adm th{padding:6px;border-bottom:1px solid #eef1f5;text-align:start}`;

  /* ---------- Data ---------- */
  async function loadPackages() {
    const out = $('esResults'); out.innerHTML = '<div class="empty">Loading live packages…</div>';
    const qs = E.scope === 'local' ? (E.country ? `country=${E.country}` : '') : `scope=${E.scope}${E.country ? `&country=${E.country}` : ''}`;
    try { E.data = await get(`/api/esim/packages?${qs}`); } catch (e) { E.data = null; out.innerHTML = `<div class="notice warn">Packages could not be loaded: ${esc(e.message)}.</div>`; return; }
    drawPackages(); drawProviders();
  }
  function filtered() {
    const f = E.f; let list = (E.data?.packages || []).filter((p) => (E.scope === 'local' ? p.scope === 'local' : E.scope === 'global' ? p.scope === 'global' : p.scope === 'regional'));
    if (f.provider) list = list.filter((p) => p.provider === f.provider);
    if (f.data === 'unl') list = list.filter((p) => p.unlimited); else if (f.data) list = list.filter((p) => p.unlimited || (p.dataMB || 0) >= Number(f.data) * 1024);
    if (f.days) { const [a, b] = f.days.split('-').map(Number); list = list.filter((p) => p.days >= a && p.days <= b); }
    if (f.g5) list = list.filter((p) => p.speeds.includes('5G'));
    if (f.calls) list = list.filter((p) => p.calls > 0); if (f.sms) list = list.filter((p) => p.sms > 0);
    if (f.hotspot) list = list.filter((p) => p.hotspot === true); if (f.topup) list = list.filter((p) => p.topup === true);
    const per = (p) => (p.unlimited ? 0 : p.price.amount / ((p.dataMB || 1) / 1024));
    const sorts = { price: (a, b) => a.price.amount - b.price.amount, data: (a, b) => (b.unlimited - a.unlimited) || (b.dataMB || 0) - (a.dataMB || 0), days: (a, b) => b.days - a.days, value: (a, b) => per(a) - per(b) };
    return list.sort(sorts[f.sort] || sorts.price);
  }
  const PNAME = (id) => E.status?.providers.find((p) => p.id === id)?.name || id;
  function drawPackages() {
    const out = $('esResults'), d = E.data; if (!d) return;
    const connected = d.providers.filter((p) => p.connected);
    const where = E.country ? (E.countries.find((c) => c.code === E.country)?.name || E.country) : E.scope === 'global' ? 'worldwide' : 'all destinations';
    if (!connected.length) {
      out.innerHTML = `<div class="notice">Live eSIM prices for ${esc(where)} appear here as soon as Aiva's reseller accounts are approved. Until then, every provider below opens on its own website in this tab, and you can come back with your browser's Back button.</div>`;
      return;
    }
    const list = filtered(), sales = d.sales;
    $('esCount').textContent = `${list.length} of ${d.packages.length} packages for ${where}`;
    out.innerHTML = list.length ? `<div class="es-grid">${list.slice(0, 120).map((p, i) => `<div class="es-pk">
      <div class="row"><b>${esc(PNAME(p.provider))}</b><span class="mini">${esc(p.scope === 'local' ? '' : p.scope === 'global' ? 'Global' : esc(p.region || 'Regional'))}</span></div>
      <div class="big">${fmtData(p.dataMB, p.unlimited)}</div><div class="mini">${p.days} ${p.days === 1 ? 'day' : 'days'}${p.operator ? ` · ${esc(p.operator)}` : ''}${p.scope !== 'local' ? ` · ${p.countries.length} countries` : ''}</div>
      <div class="es-tags">${p.speeds.map((s) => `<span>${esc(s)}</span>`).join('')}${p.calls ? `<span>📞 ${p.calls} min</span>` : ''}${p.sms ? `<span>✉️ ${p.sms} SMS</span>` : ''}${p.topup ? '<span>Top-ups</span>' : ''}${p.unlimited ? '<span>Fair use applies</span>' : ''}</div>
      <div class="price">${gbp(p.price.amount)}<span class="mini">${esc(fx(p.price.amount))}</span></div>
      ${sales.ready ? `<button type="button" class="btn gold" data-buy="${i}">Buy in Aiva</button>` : `<div class="mini">${esc(sales.reason)}.</div>`}</div>`).join('')}</div>${list.length > 120 ? '<p class="mini">Refine the filters to see more.</p>' : ''}`
      : '<div class="empty">No package matches these filters.</div>';
    out.querySelectorAll('[data-buy]').forEach((b) => (b.onclick = () => buy(list[+b.dataset.buy])));
    const bad = d.sources.filter((s) => !s.ok);
    if (bad.length) out.insertAdjacentHTML('afterbegin', `<div class="notice warn">${bad.map((s) => esc(PNAME(s.id))).join(', ')} could not be reached just now; their packages are missing from this list.</div>`);
    out.insertAdjacentHTML('beforeend', `<div class="mk-src mini" style="margin-top:8px">Prices in GBP include Aiva's service; provider costs are converted at the live rate${d.rate?.live ? ` (${new Date(d.rate.live).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})` : ''}. Updated ${new Date(d.updated).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.${sales.testMode ? ' <b>Test payments: no real eSIM is charged.</b>' : ''}</div>`);
  }
  function drawProviders() {
    const box = $('esProviders'), list = E.data?.providers || E.status?.providers || [];
    box.innerHTML = list.map((p) => `<div class="es-prov"><div><b>${esc(p.name)}</b><small>${p.connected ? `<span class="es-ok">✓ Packages and checkout in Aiva</span>${p.sandbox ? ' (test account)' : ''}` : 'Compare and buy on the provider\'s site, opens in this tab'}</small></div>
      ${p.connected ? '' : `<a class="btn light" href="${esc(p.link)}" rel="noopener${p.affiliate ? ' sponsored' : ''}" data-ext="${esc(p.id)}">Open ${esc(p.name)} ↗</a>`}</div>`).join('');
    box.onclick = (e) => { const a = e.target.closest('[data-ext]'); if (a) store.set('return', { at: Date.now(), country: E.country }); };
  }

  /* ---------- Buying ---------- */
  function sheet(html) { const d = $('esDlg'); $('esSheet').innerHTML = `<div style="text-align:end"><button type="button" class="btn light" data-close aria-label="Close">✕</button></div>${html}`; d.hidden = false; return $('esSheet'); }
  function compatibility() {
    const ua = navigator.userAgent, ios = /iPhone|iPad/.test(ua), android = /Android/.test(ua);
    return `<details open><summary><b>Does my phone support eSIM?</b></summary><ul style="padding-inline-start:18px;line-height:1.55;margin:6px 0">
      <li>Quickest check on any phone: dial <b>*#06#</b>. If an <b>EID</b> number appears, your phone supports eSIM.</li>
      ${ios ? '<li>iPhone: iPhone XS, XR and every later model support eSIM. Check Settings → General → About for <b>Digital SIM</b>.</li>' : ''}
      ${android ? '<li>Android: open Settings → Connections (or Network) → SIM manager and look for <b>Add eSIM</b>.</li>' : ''}
      <li>Your phone must be <b>unlocked</b> (not locked to one mobile network).</li></ul></details>`;
  }
  function buy(p, iccid = '') {
    const s = sheet(`<h3 style="margin:0 0 6px">${iccid ? 'Top up' : 'Buy eSIM'}: ${esc(p.title)}</h3><div class="mini">${esc(PNAME(p.provider))} · ${fmtData(p.dataMB, p.unlimited)} · ${p.days} days</div>
      <div class="price" style="font-size:24px;font-weight:900;margin:8px 0">${gbp(p.price.amount)}<span class="mini">${esc(fx(p.price.amount))}</span></div>${iccid ? '' : compatibility()}
      <form id="esBuyForm"><div class="field"><label for="esEmail">Email for the receipt and install details</label><input id="esEmail" type="email" autocomplete="email" required></div>
      <label class="row" style="justify-content:flex-start;gap:8px;margin:10px 0"><input type="checkbox" id="esCompat" required> My phone supports eSIM and is unlocked</label>
      <button class="btn gold" type="submit" style="width:100%">Pay ${gbp(p.price.amount)} securely</button><div class="mini" id="esBuyMsg" role="status" style="margin-top:6px">You pay on Stripe's secure page in this tab and come straight back to Aiva for the QR code.</div></form>`);
    s.querySelector('#esBuyForm').onsubmit = async (e) => {
      e.preventDefault(); const msg = $('esBuyMsg'); msg.textContent = 'Opening secure payment…';
      try {
        const d = await get('/api/esim/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: p.provider, packageId: p.packageId, country: E.country, email: $('esEmail').value, compatible: $('esCompat').checked, ...(iccid ? { iccid } : {}) }) });
        location.assign(d.url);
      } catch (err) { msg.textContent = err.message; }
    };
  }
  /* Back from Stripe: confirm with the provider, then show the QR code. */
  async function returned() {
    const u = new URL(location.href), sid = u.searchParams.get('session_id');
    if (u.searchParams.get('aivaEsim') === 'cancelled') { history.replaceState(null, '', '/#esim'); sheet('<p>Payment cancelled. Nothing was charged.</p>'); return; }
    if (u.searchParams.get('aivaEsim') !== 'paid' || !/^cs_/.test(sid || '')) return;
    history.replaceState(null, '', '/#esim');
    sheet('<p>Payment received. Issuing your eSIM…</p>');
    for (let i = 0; i < 12; i++) {
      let o; try { o = await get(`/api/esim/order?session_id=${encodeURIComponent(sid)}`); } catch (e) { sheet(`<p>${esc(e.message)}</p>`); return; }
      if (o.status === 'fulfilled') { save({ ...o, session: sid }); return showEsim(E.mine[0]); }
      if (o.status === 'refunded' || o.status === 'failed') { sheet(`<p>${esc(o.error || 'The eSIM could not be issued.')}</p><p class="mini">Reference ${esc(o.ref)}</p>`); return; }
      await new Promise((r) => setTimeout(r, 2500));
    }
    sheet('<p>Your payment is confirmed and the provider is still issuing the eSIM. Open My eSIMs in a minute; it will appear there.</p>');
    save({ ref: '', session: sid, status: 'pending' });
  }
  function save(o) {
    if (o.kind === 'topup') { const m = E.mine.find((x) => x.iccid === o.iccid); if (m) m.topups = [...(m.topups || []), { title: o.title, at: Date.now() }]; }
    else E.mine = [{ ...o, at: Date.now() }, ...E.mine.filter((x) => x.session !== o.session)];
    store.set('mine', E.mine); drawMine();
  }

  /* ---------- My eSIMs ---------- */
  function qr(text) { try { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); } catch { return ''; } }
  function showEsim(m) {
    if (!m) return;
    const parts = /^LPA:1\$([^$]+)\$(.+)$/.exec(m.lpa || '');
    const s = sheet(`<h3 style="margin:0 0 4px">📶 ${esc(m.title || 'eSIM')}</h3><div class="mini">${esc(PNAME(m.provider))} · ${esc(m.data === 'unlimited' ? 'Unlimited' : fmtData(Number(m.data)))} · ${esc(m.days)} days · ref ${esc(m.ref)}</div>
      ${m.lpa ? `<p><b>Install:</b> on the phone that will use it, open Settings → Mobile/Cellular → Add eSIM → Use QR code, and scan this from another screen. Install it before you travel; data starts as the plan says.</p><div class="es-qr">${qr(m.lpa)}</div>
      ${m.apple ? `<p><a class="btn" href="${esc(m.apple)}">Install directly on this iPhone</a></p>` : ''}
      ${parts ? `<p class="mini">Manual entry: SM-DP+ address</p><div class="es-mono">${esc(parts[1])}</div><p class="mini">Activation code</p><div class="es-mono">${esc(parts[2])}</div>` : `<div class="es-mono">${esc(m.lpa)}</div>`}` : '<p>Install details are still being issued.</p>'}
      ${m.iccid ? `<p class="mini">ICCID ${esc(m.iccid)}</p><div id="esUse"><button type="button" class="btn light" id="esUseBtn">Check remaining data</button> <button type="button" class="btn light" id="esTopBtn">Top up</button></div>` : ''}`);
    if (!m.iccid) return;
    s.querySelector('#esUseBtn').onclick = async () => {
      const box = $('esUse'); box.innerHTML = '<span class="mini">Checking…</span>';
      try {
        const u = await get(`/api/esim/usage?provider=${m.provider}&iccid=${m.iccid}&session_id=${encodeURIComponent(m.session)}`);
        const p = u.unlimited || !u.totalMB ? null : Math.max(0, Math.min(100, (u.remainingMB / u.totalMB) * 100));
        box.innerHTML = `<div><b>${u.unlimited ? 'Unlimited data' : `${fmtData(u.remainingMB)} left of ${fmtData(u.totalMB)}`}</b></div>${p != null ? `<div class="es-bar"><i style="width:${p.toFixed(0)}%"></i></div>` : ''}<div class="mini">${u.expires ? `Expires ${new Date(u.expires).toLocaleString('en-GB')}` : ''}${u.status ? ` · ${esc(u.status)}` : ''} · ${esc(u.source)}</div>`;
      } catch (e) { box.innerHTML = `<div class="notice warn">${esc(e.message)}</div>`; }
    };
    s.querySelector('#esTopBtn').onclick = async () => {
      const box = $('esUse'); box.innerHTML = '<span class="mini">Loading top-ups…</span>';
      try {
        const { topups } = await get(`/api/esim/topups?provider=${m.provider}&iccid=${m.iccid}&session_id=${encodeURIComponent(m.session)}`);
        box.innerHTML = topups.length ? topups.map((t, i) => `<div class="es-prov"><span>${fmtData(t.dataMB, t.unlimited)} · ${t.days} days</span><button type="button" class="btn gold" data-tu="${i}">${gbp(t.price.amount)}</button></div>`).join('') : '<p class="mini">This provider offers no top-up for this eSIM.</p>';
        box.querySelectorAll('[data-tu]').forEach((b) => (b.onclick = () => buy(topups[+b.dataset.tu], m.iccid)));
      } catch (e) { box.innerHTML = `<div class="notice warn">${esc(e.message)}</div>`; }
    };
  }
  function drawMine() {
    const box = $('esMine'); if (!box) return;
    box.innerHTML = E.mine.length ? E.mine.map((m, i) => `<div class="es-prov"><div><b>${esc(m.title || 'eSIM (being issued)')}</b><small>${esc(PNAME(m.provider || ''))}${m.country ? ` · ${esc(m.country)}` : ''} · bought ${new Date(m.at).toLocaleDateString('en-GB')}${m.topups?.length ? ` · ${m.topups.length} top-up(s)` : ''}</small></div><button type="button" class="btn light" data-mine="${i}">Open</button></div>`).join('')
      : '<div class="empty">eSIMs you buy in Aiva appear here with their QR code, remaining data and expiry. They are kept on this phone.</div>';
    box.onclick = async (e) => {
      const i = e.target.closest('[data-mine]')?.dataset.mine; if (i == null) return;
      const m = E.mine[+i];
      if (!m.iccid && m.session) { try { const o = await get(`/api/esim/order?session_id=${encodeURIComponent(m.session)}`); if (o.status === 'fulfilled') { Object.assign(m, o); store.set('mine', E.mine); } } catch {} }
      showEsim(m);
    };
  }

  /* ---------- Owner dashboard (token kept for this browser session only) ----------
     Hidden from customers: it only appears when the page is opened with ?owner in the address
     (for example app.aivatrading.uk/?owner#esim) or after the owner has signed in during this session. */
  function ownerMode() {
    try { return new URLSearchParams(location.search).has('owner') || !!sessionStorage.getItem('aiva-admin'); } catch { return false; }
  }
  async function admin() {
    const box = $('esAdmin'); let tok = ''; try { tok = sessionStorage.getItem('aiva-admin') || ''; } catch {}
    if (!tok) { box.innerHTML = '<form id="esAdmForm" class="row"><input id="esAdmTok" type="password" placeholder="Owner access token" autocomplete="current-password" style="flex:1;border:1px solid #dbe1eb;border-radius:10px;padding:10px"><button class="btn" type="submit">Open</button></form>'; $('esAdmForm').onsubmit = (e) => { e.preventDefault(); try { sessionStorage.setItem('aiva-admin', $('esAdmTok').value); } catch {} admin(); }; return; }
    box.innerHTML = '<div class="empty">Loading sales…</div>';
    try {
      const d = await get('/api/esim/admin?days=30', { headers: { Authorization: `Bearer ${tok}` } });
      const t = d.totals, tr = (rows, cols) => `<table><tr>${cols.map((c) => `<th>${c[0]}</th>`).join('')}</tr>${rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(c[1](r))}</td>`).join('')}</tr>`).join('')}</table>`;
      box.innerHTML = `<div class="es-adm"><div class="stats"><div class="stat"><small>eSIMs sold (30 days)</small><span class="num">${t.orders}</span></div><div class="stat"><small>Revenue</small><span class="num">${gbp(t.revenue)}</span></div><div class="stat"><small>Margin after costs and Stripe fees</small><span class="num">${gbp(d.margin)}</span></div></div>
        <p class="mini">Provider costs ${gbp(t.cost)} · Stripe fees ${gbp(t.stripeFees)} · refunds ${gbp(t.refunds)} · payments: ${esc(d.payments)} · margin setting ${d.marginPercent}%</p>
        <h4>By provider</h4>${tr(d.byProvider, [['Provider', (r) => PNAME(r.key)], ['Orders', (r) => r.orders], ['Revenue', (r) => gbp(r.revenue)], ['Margin', (r) => gbp(r.margin)]])}
        <h4>By destination</h4>${tr(d.byCountry.slice(0, 15), [['Country', (r) => r.key], ['Orders', (r) => r.orders], ['Revenue', (r) => gbp(r.revenue)]])}
        <h4>Recent orders</h4>${tr(d.recent.slice(0, 20), [['Date', (r) => r.created.slice(0, 10)], ['Ref', (r) => r.ref], ['Package', (r) => r.title], ['Paid', (r) => gbp(r.revenue)], ['Status', (r) => r.esim]])}
        <p class="mini">${esc(d.affiliates)}</p><button type="button" class="btn light" id="esAdmOut">Sign out</button></div>`;
      $('esAdmOut').onclick = () => { try { sessionStorage.removeItem('aiva-admin'); } catch {} admin(); };
    } catch (e) { box.innerHTML = `<div class="notice warn">${esc(e.message)}</div><button type="button" class="btn light" id="esAdmOut">Try another token</button>`; $('esAdmOut').onclick = () => { try { sessionStorage.removeItem('aiva-admin'); } catch {} admin(); }; }
  }

  /* ---------- Page ---------- */
  function render() {
    if (!$('es-css')) { const st = document.createElement('style'); st.id = 'es-css'; st.textContent = CSS; document.head.append(st); }
    panel.innerHTML = `<div class="es-wrap"><div class="es-hero"><div class="eyebrow" style="color:#f3cf86">Aiva eSIM</div><h2>Mobile data in 200+ destinations</h2><p>Compare local, regional and global eSIMs from leading providers and install with a QR code before you fly.</p>
      <form class="es-search" id="esForm" role="search"><input id="esCountry" list="esCountries" placeholder="Where are you going? e.g. Turkey, Japan, United States" autocomplete="off" aria-label="Destination"><button class="btn gold" type="submit">Find eSIMs</button></form><datalist id="esCountries"></datalist>
      <div class="es-scope" role="group" aria-label="Coverage">${[['local', 'One country'], ['regional', 'Regional'], ['global', 'Global']].map(([k, l]) => `<button type="button" data-scope="${k}" aria-pressed="${k === E.scope}">${l}</button>`).join('')}</div></div>
      <div class="card"><div class="es-filters">
        <select id="esProv" aria-label="Provider"><option value="">All providers</option></select>
        <select id="esSort" aria-label="Sort"><option value="price">Cheapest first</option><option value="value">Best price per GB</option><option value="data">Most data</option><option value="days">Longest validity</option></select>
        <select id="esData" aria-label="Data"><option value="">Any data</option>${[1, 2, 3, 5, 10, 20, 50, 100].map((g) => `<option value="${g}">${g} GB or more</option>`).join('')}<option value="unl">Unlimited only</option></select>
        <select id="esDays" aria-label="Validity"><option value="">Any validity</option><option value="1-3">1–3 days</option><option value="4-7">4–7 days</option><option value="8-15">8–15 days</option><option value="16-30">16–30 days</option><option value="31-90">31–90 days</option><option value="91-365">91–365 days</option></select></div>
        <div class="es-checks">${[['g5', '5G'], ['calls', 'Calls'], ['sms', 'SMS'], ['hotspot', 'Hotspot'], ['topup', 'Top-ups']].map(([k, l]) => `<label><input type="checkbox" data-chk="${k}"> ${l}</label>`).join('')}</div>
        <div class="mini" id="esCount" style="margin-top:8px"></div></div>
      <div id="esResults"></div>
      <div class="section-head"><h3>My eSIMs</h3></div><div class="card" id="esMine"></div>
      <div class="section-head"><h3>Providers</h3></div><div class="card"><div id="esProviders"></div><p class="mini">Providers marked ✓ sell inside Aiva. Others open their own website in this tab; prices there are set by the provider.</p></div>
      <details class="card"${ownerMode() ? '' : ' hidden'}><summary><b>Owner dashboard</b></summary><div id="esAdmin" style="margin-top:10px"></div></details>
      <div class="es-dlg" id="esDlg" hidden><div class="es-sheet" id="esSheet" role="dialog" aria-modal="true" aria-label="Aiva eSIM"></div></div></div>`;
    $('esCountries').innerHTML = E.countries.map((c) => `<option value="${esc(c.name)}">`).join('');
    if (E.country) $('esCountry').value = E.countries.find((c) => c.code === E.country)?.name || '';
    $('esProv').innerHTML += (E.status?.providers || []).filter((p) => p.connected).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    $('esForm').onsubmit = (e) => { e.preventDefault(); pick($('esCountry').value); };
    $('esCountry').onchange = () => pick($('esCountry').value);
    panel.querySelector('.es-scope').onclick = (e) => { const b = e.target.closest('[data-scope]'); if (!b) return; E.scope = b.dataset.scope; panel.querySelectorAll('[data-scope]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); loadPackages(); };
    for (const [id, k] of [['esProv', 'provider'], ['esSort', 'sort'], ['esData', 'data'], ['esDays', 'days']]) $(id).onchange = (e) => { E.f[k] = e.target.value; drawPackages(); };
    panel.querySelectorAll('[data-chk]').forEach((c) => (c.onchange = () => { E.f[c.dataset.chk] = c.checked; drawPackages(); }));
    $('esDlg').onclick = (e) => { if (e.target.id === 'esDlg' || e.target.closest('[data-close]')) $('esDlg').hidden = true; };
    panel.querySelector('details.card').addEventListener('toggle', (e) => { if (e.target.open) admin(); }, { once: true });
    drawMine(); drawProviders();
  }
  function pick(text) {
    const t = String(text || '').trim().toLowerCase(); if (!t) return;
    const c = E.countries.find((x) => x.name.toLowerCase() === t || x.code.toLowerCase() === t) || E.countries.find((x) => x.name.toLowerCase().startsWith(t));
    if (!c) { $('esResults').innerHTML = '<div class="notice warn">Choose a destination from the list.</div>'; return; }
    E.country = c.code; store.set('country', c.code); $('esCountry').value = c.name;
    if (E.scope === 'global') { E.scope = 'local'; panel.querySelectorAll('[data-scope]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.scope === 'local'))); }
    loadPackages();
  }
  let started = false;
  async function open() {
    if (started) return; started = true;
    try { [E.status, { countries: E.countries }] = await Promise.all([get('/api/esim/status'), get('/api/esim/countries')]); } catch (e) { panel.innerHTML = `<div class="notice warn">Aiva eSIM could not load: ${esc(e.message)}.</div>`; started = false; return; }
    render();
    const q = new URL(location.href).searchParams.get('esim');
    if (q) pick(E.countries.find((c) => c.code === q.toUpperCase())?.name || q); else loadPackages();
    returned();
  }
  new MutationObserver(() => { if (panel.classList.contains('active')) open(); }).observe(panel, { attributes: true, attributeFilter: ['class'] });
  if (panel.classList.contains('active') || /[?&]aivaEsim=/.test(location.search)) { if (!panel.classList.contains('active')) document.querySelector('[data-go="esim"]')?.click(); open(); }

  /* For flight and hotel searches: suggest an eSIM for the destination country. */
  window.AivaEsim = { async show(code) { document.querySelector('[data-go="esim"]')?.click(); await open(); const c = E.countries.find((x) => x.code === code); if (c) pick(c.name); }, _state: E };
  function travelCard() {
    const travel = document.getElementById('travel'); if (!travel) return;
    let cc = ''; try { cc = (typeof AS !== 'undefined' && AS.to?.countryCode) || ''; } catch {}
    cc = String(cc).toUpperCase(); if (!/^[A-Z]{2}$/.test(cc)) return;
    let name = cc; try { name = new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) || cc; } catch {}
    let card = document.getElementById('esTravelCard');
    if (!card) { card = document.createElement('div'); card.id = 'esTravelCard'; card.className = 'card'; card.style.cssText = 'display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:12px 0'; (travel.querySelector('#asStatus') || travel.firstElementChild)?.after(card); }
    if (card.dataset.cc === cc) return; card.dataset.cc = cc;
    card.innerHTML = `<span style="font-size:30px" aria-hidden="true">📶</span><div style="flex:1;min-width:180px"><b>Mobile data in ${esc(name)}</b><p class="helper" style="margin:2px 0 0">Compare eSIM plans and install before you fly: no roaming charges, no SIM swap.</p></div><button type="button" class="btn gold" data-es-cc="${cc}">See eSIMs for ${esc(name)}</button>`;
    card.querySelector('[data-es-cc]').onclick = () => window.AivaEsim.show(cc);
  }
  document.addEventListener('submit', (e) => { if (e.target.id === 'asForm') setTimeout(travelCard, 2500); }, true);
  document.addEventListener('change', (e) => { if (e.target.id === 'asSosCountry') travelCard(); }, true);
})();
