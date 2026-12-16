/* Aiva Finance: live markets board. Up to 100 cryptocurrencies (CoinGecko, refreshed every 30 seconds, 24/7), plus a
   search of every coin CoinGecko lists,
   world currencies (live Coinbase mid-market rates every 2 minutes; ECB day-on-day change) and precious metals
   (gold, silver, platinum, palladium from the same live feed). Green and red show real moves between refreshes and
   over 1 hour / 24 hours / 7 days; charts for 1H, 1D, 1W, 1M and 1Y; rankings, top gainers and losers, favourites
   and price alerts kept on this device. Every figure shows its source and time, and whether it is live, delayed or
   offline (the last prices saved on this phone). Information only: Aiva does not buy, sell or hold anything. */
(() => {
  const fin = document.getElementById('finance'); if (!fin) return;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k, d) { try { const v = localStorage.getItem('aiva-mk-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('aiva-mk-' + k, JSON.stringify(v)); } catch {} } };
  const CRYPTO_MS = 30000, FX_MS = 120000;
  const M = { tab: 'crypto', q: '', crypto: store.get('crypto', null), fx: store.get('fx', null), day: null, prev: {}, flash: {}, found: null, favs: new Set(store.get('favs', ['crypto:bitcoin', 'crypto:ethereum', 'fx:USD', 'fx:EUR', 'metal:XAU'])), alerts: store.get('alerts', []), err: {}, at: store.get('at', {}) };
  const pref = () => { try { return localStorage.getItem('aiva-display-currency') || 'GBP'; } catch { return 'GBP'; } };
  const money = (n, c) => { if (!Number.isFinite(n)) return '–'; const d = n >= 1000 ? 2 : n >= 1 ? 4 : n >= 0.01 ? 5 : 8; try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: c, maximumFractionDigits: d, minimumFractionDigits: Math.min(2, d) }).format(n); } catch { return `${n.toFixed(d)} ${c}`; } };
  const pct = (v) => (Number.isFinite(v) ? `<span class="mk-ch ${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '▲' : v < 0 ? '▼' : '•'} ${Math.abs(v).toFixed(2)}%</span>` : '<span class="mk-ch">–</span>');
  const big = (n) => (Number.isFinite(n) ? new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 2 }).format(n) : '–');
  const time = (t) => (t ? new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–');
  const METAL_NAMES = { XAU: 'Gold', XAG: 'Silver', XPT: 'Platinum', XPD: 'Palladium' };
  const get = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`); return d; };

  const CSS = `.mk-card{padding:16px}.mk-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
  .mk-state{font-size:12px;font-weight:800;border-radius:99px;padding:5px 10px;background:#e3f6ee;color:#12805d}.mk-state.delayed{background:#fff6e8;color:#8a5a12}.mk-state.offline{background:#fdecec;color:#a12626}
  .mk-tabs{display:flex;gap:6px;overflow-x:auto;margin:12px 0 8px;scrollbar-width:none}.mk-tabs button{flex:none;border:1px solid #dfe4ec;background:#fff;border-radius:99px;padding:8px 13px;font-weight:750;min-height:40px;color:#1c2b4e}
  .mk-tabs button[aria-pressed=true]{background:#1c2b4e;color:#fff;border-color:#1c2b4e}
  .mk-row{display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:8px;align-items:center;padding:10px 2px;border-bottom:1px solid #eef1f5;cursor:pointer}
  .mk-row:hover{background:#f7f9fc}.mk-star{border:0;background:none;font-size:18px;min-width:28px;min-height:36px;color:#c7cdd8}.mk-star[aria-pressed=true]{color:#e8a92c}
  .mk-name b{display:block}.mk-name small{color:#627089}.mk-name img{width:18px;height:18px;vertical-align:-3px;margin-inline-end:5px;border-radius:50%}
  .mk-px{text-align:end;font-variant-numeric:tabular-nums}.mk-px b{display:block;border-radius:6px;padding:1px 4px;transition:background .9s}
  .mk-px b.flash-up{background:#c9f2df;color:#0b6b47}.mk-px b.flash-down{background:#fbd5d5;color:#9e1c1c}
  .mk-ch{font-size:12px;font-weight:800;color:#627089;white-space:nowrap}.mk-ch.up{color:#12805d}.mk-ch.down{color:#c62828}
  .mk-list{max-height:520px;overflow:auto}.mk-src{font-size:11px;color:#627089;margin-top:8px;line-height:1.5}
  .mk-ranges{display:flex;gap:6px;margin:10px 0}.mk-ranges button{border:1px solid #dfe4ec;background:#fff;border-radius:9px;padding:6px 10px;font-weight:750;min-height:38px}.mk-ranges button[aria-pressed=true]{background:#1c2b4e;color:#fff}
  .mk-chart{width:100%;height:190px;display:block}.mk-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 12px;font-size:13px;margin:8px 0}.mk-stats span{color:#627089}
  .mk-dlg{position:fixed;inset:0;background:#0b17345c;z-index:80;display:flex;align-items:flex-end;justify-content:center}.mk-dlg[hidden]{display:none}
  .mk-sheet{background:#fff;border-radius:18px 18px 0 0;max-width:640px;width:100%;max-height:90vh;overflow:auto;padding:16px 16px calc(16px + env(safe-area-inset-bottom))}
  @media(min-width:700px){.mk-dlg{align-items:center}.mk-sheet{border-radius:18px}}
  .mk-alert{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.mk-alert select,.mk-alert input{border:1px solid #dbe1eb;border-radius:10px;padding:9px;min-height:42px}
  .mk-banner{position:fixed;left:12px;right:12px;bottom:calc(80px + env(safe-area-inset-bottom));z-index:90;background:#1c2b4e;color:#fff;border-radius:14px;padding:12px 14px;box-shadow:0 8px 24px #0006;max-width:560px;margin:auto}`;

  /* ---------- Data ---------- */
  async function loadCrypto() {
    try {
      const d = await get(`/api/finance/crypto?currency=${encodeURIComponent(pref())}&limit=100`);
      for (const c of d.coins) { const old = M.crypto?.currency === d.currency ? M.crypto.coins.find((x) => x.id === c.id)?.price : null; if (Number.isFinite(old) && old !== c.price) M.flash['crypto:' + c.id] = c.price > old ? 'up' : 'down'; }
      M.crypto = d; M.at.crypto = Date.now(); M.err.crypto = ''; store.set('crypto', d); store.set('at', M.at);
    } catch (e) { M.err.crypto = e.message; }
  }
  async function loadFx() {
    try {
      const d = await get(`/api/finance/fx?base=${encodeURIComponent(pref())}`);
      for (const [c, r] of Object.entries(d.rates || {})) { const o = M.fx?.base === d.base ? M.fx.rates?.[c] : null; if (Number.isFinite(o) && o !== r) M.flash[(d.kinds?.[c] === 'metal' ? 'metal:' : 'fx:') + c] = 1 / r > 1 / o ? 'up' : 'down'; }
      M.fx = d; M.at.fx = Date.now(); M.err.fx = ''; store.set('fx', d); store.set('at', M.at);
    } catch (e) { M.err.fx = e.message; }
    if (!M.day || M.day.base !== pref()) { try { M.day = await get(`/api/finance/fxchange?base=${encodeURIComponent(pref())}`); } catch {} }
  }
  /* Search every coin CoinGecko lists through /api/finance/crypto-search (the key stays on the server). */
  async function search(q) {
    M.searching = true; draw();
    try { const d = await get(`/api/finance/crypto-search?q=${encodeURIComponent(q)}&currency=${encodeURIComponent(pref())}`); if (q === M.q) M.found = d; }
    catch {} finally { M.searching = false; if (q === M.q) { if (M.tab !== 'crypto' && M.found?.coins?.length) { M.tab = 'crypto'; document.querySelectorAll('#mkCard [data-tab]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.tab === 'crypto'))); } draw(); } }
  }
  /* Live: refreshed on schedule. Delayed: the last refresh failed or the provider's own time is old. Offline: no connection, prices saved on this phone. */
  function state(kind) {
    if (!navigator.onLine) return ['offline', 'Offline'];
    const at = M.at[kind], every = kind === 'crypto' ? CRYPTO_MS : FX_MS;
    if (!at) return ['delayed', 'Loading'];
    if (M.err[kind] || Date.now() - at > every * 2.5 || (kind === 'crypto' && (M.crypto?.stale || M.crypto?.rateLimited))) return ['delayed', 'Delayed'];
    if (kind === 'crypto') { const newest = Math.max(...(M.crypto?.coins || []).map((c) => Date.parse(c.updated) || 0)); if (newest && Date.now() - newest > 10 * 60000) return ['delayed', 'Delayed']; }
    return ['live', 'Live'];
  }

  /* ---------- Rows ---------- */
  function rows() {
    const cur = pref(), out = [];
    const coinRow = (c, d, found) => ({ key: 'crypto:' + c.id, kind: 'crypto', id: c.id, sym: c.symbol, name: c.name, img: c.image, price: c.price, cur: d.currency, rank: c.rank, ch1h: c.change1h, ch24: c.change24h, ch7d: c.change7d, cap: c.marketCap, vol: c.volume, hi: c.high24h, lo: c.low24h, updated: c.updated, src: d.source, conv: d.converted || null, found });
    for (const c of M.crypto?.coins || []) out.push(coinRow(c, M.crypto, false));
    /* Coins found by the CoinGecko search (any listed coin, not only the top 100), priced in the same currency. */
    if (M.found && M.found.currency === M.crypto?.currency && Array.isArray(M.found.coins)) for (const c of M.found.coins) if (Number.isFinite(c.price) && !out.some((r) => r.key === 'crypto:' + c.id)) out.push(coinRow(c, M.found, true));
    const fx = M.fx;
    if (fx) for (const [c, r] of Object.entries(fx.rates || {})) {
      if (c === fx.base || !(r > 0)) continue;
      const kind = fx.kinds?.[c] === 'metal' ? 'metal' : fx.kinds?.[c] === 'crypto' ? null : 'fx'; if (!kind) continue;
      out.push({ key: kind + ':' + c, kind, id: c, sym: c, name: kind === 'metal' ? `${METAL_NAMES[c] || c} (troy ounce)` : fx.names?.[c] || c, price: 1 / r, cur: fx.base, ch24: kind === 'fx' ? M.day?.change?.[c] ?? null : null, src: fx.sources?.[c] === 'live' ? 'Coinbase live mid-market' : fx.sources?.[c] === 'ecb' ? 'European Central Bank' : 'ExchangeRate-API daily', updated: fx.sources?.[c] === 'live' ? fx.live : fx.date || fx.updated });
    }
    void cur;
    return out;
  }
  function view() {
    const all = rows(), q = M.q.toLowerCase(), match = (r) => !q || r.sym.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || (r.found && String(M.found?.query || '').toLowerCase() === q);
    let list;
    if (M.tab === 'crypto') list = all.filter((r) => r.kind === 'crypto' && (!r.found || q)).sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9));
    else if (M.tab === 'fx') { const top = ['USD', 'EUR', 'GBP', 'CNY', 'JPY', 'AED', 'SAR', 'TRY', 'IQD', 'INR', 'CHF', 'CAD', 'AUD']; list = all.filter((r) => r.kind === 'fx').sort((a, b) => ((top.indexOf(a.id) + 1 || 99) - (top.indexOf(b.id) + 1 || 99)) || a.id.localeCompare(b.id)); }
    else if (M.tab === 'metal') list = all.filter((r) => r.kind === 'metal');
    else if (M.tab === 'fav') list = all.filter((r) => M.favs.has(r.key));
    else { const pool = all.filter((r) => Number.isFinite(r.ch24)); list = pool.sort((a, b) => (M.tab === 'gainers' ? b.ch24 - a.ch24 : a.ch24 - b.ch24)).filter((r) => (M.tab === 'gainers' ? r.ch24 > 0 : r.ch24 < 0)).slice(0, 25); }
    return list.filter(match);
  }
  function draw() {
    const box = $('mkList'); if (!box) return;
    const kind = M.tab === 'fx' || M.tab === 'metal' ? 'fx' : 'crypto', [cls, label] = state(kind);
    const pill = $('mkState'); pill.className = 'mk-state ' + cls; pill.textContent = `● ${label} · ${time(M.at[kind])}`;
    const list = view();
    box.innerHTML = list.length ? list.map((r) => `<div class="mk-row" data-key="${esc(r.key)}" role="button" tabindex="0">
      <button type="button" class="mk-star" data-fav="${esc(r.key)}" aria-pressed="${M.favs.has(r.key)}" aria-label="Favourite ${esc(r.sym)}">★</button>
      <div class="mk-name">${r.img ? `<img src="${esc(r.img)}" alt="" loading="lazy">` : ''}<b>${r.rank ? `<span class="mini">#${r.rank}</span> ` : ''}${esc(r.sym)}</b><small>${esc(r.name)}</small></div>
      <div class="mk-px"><b class="${M.flash[r.key] ? 'flash-' + M.flash[r.key] : ''}">${money(r.price, r.cur)}</b>${r.kind === 'crypto' ? `${pct(r.ch1h)} ${pct(r.ch24)}` : pct(r.ch24)}</div></div>`).join('')
      : `<div class="empty">${M.tab === 'fav' ? 'Tap ★ on any coin, currency or metal to keep it here.' : M.err[kind] ? `Prices could not be loaded: ${esc(M.err[kind])}` : 'Loading…'}</div>`;
    setTimeout(() => { M.flash = {}; box.querySelectorAll('.flash-up,.flash-down').forEach((b) => b.classList.remove('flash-up', 'flash-down')); }, 1400);
    const src = kind === 'crypto' ? `Crypto: ${esc(M.crypto?.source || 'CoinGecko')} market data, refreshed every 30 seconds, 24/7. ▲▼ show 1-hour and 24-hour change.${M.crypto?.stale ? ` <b>The price service is busy: showing prices from ${esc(time(M.crypto.staleSince))}.</b>` : M.crypto?.rateLimited ? ' <b>CoinGecko is busy: main coins only, from Coinbase, until it is back.</b>' : ''}${M.crypto?.converted ? ' ' + esc(M.crypto.converted.note) : ''}${M.searching ? ' Searching every listed coin…' : ''}` : `Currencies and metals: live Coinbase mid-market rates refreshed every 2 minutes; 24-hour change from European Central Bank reference rates (${esc(M.day ? `${M.day.from} → ${M.day.to}` : 'loading')}). Metals: price of one troy ounce.`;
    $('mkSrc').innerHTML = `${src} Prices in ${esc(M.crypto?.currency || M.fx?.base || pref())}; change it under Display currency.${cls === 'offline' ? ' <b>Offline: showing the last prices saved on this phone.</b>' : ''} Indicative only; Aiva does not buy, sell or hold cryptocurrency or currency.`;
  }

  /* ---------- Detail, chart, alerts ---------- */
  const RANGES = [['1h', '1H'], ['1d', '1D'], ['7d', '1W'], ['30d', '1M'], ['1y', '1Y']];
  function svgChart(pts, cur) {
    const W = 600, H = 190, P = 6, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), dy = y1 - y0 || 1;
    const X = (t) => P + ((t - x0) / (x1 - x0 || 1)) * (W - 2 * P), Y = (v) => H - 22 - ((v - y0) / dy) * (H - 40);
    const up = ys[ys.length - 1] >= ys[0], col = up ? '#12805d' : '#c62828';
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
    const lab = (t) => { const span = x1 - x0; return new Date(t).toLocaleString('en-GB', span < 2 * 86400e3 ? { hour: '2-digit', minute: '2-digit' } : span < 60 * 86400e3 ? { day: 'numeric', month: 'short' } : { month: 'short', year: '2-digit' }); };
    return `<svg class="mk-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Price chart, ${up ? 'up' : 'down'} ${(((ys[ys.length - 1] / ys[0]) - 1) * 100).toFixed(2)}%">
      <path d="${d}L${X(x1)},${H - 22}L${X(x0)},${H - 22}Z" fill="${col}" fill-opacity=".08"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <text x="${P}" y="12" font-size="11" fill="#627089">${esc(money(y1, cur))}</text><text x="${P}" y="${H - 26}" font-size="11" fill="#627089">${esc(money(y0, cur))}</text>
      <text x="${P}" y="${H - 6}" font-size="11" fill="#627089">${esc(lab(x0))}</text><text x="${W - P}" y="${H - 6}" font-size="11" fill="#627089" text-anchor="end">${esc(lab(x1))}</text></svg>`;
  }
  async function chart(r, range) {
    const el = $('mkChart'); if (!el) return;
    el.innerHTML = '<div class="empty">Loading chart…</div>';
    document.querySelectorAll('#mkRanges [data-range]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.range === range)));
    try {
      if (r.kind === 'metal') throw new Error('Free feeds publish no price history for precious metals; live prices only');
      const qs = r.kind === 'crypto' ? `kind=crypto&id=${encodeURIComponent(r.id)}&currency=${encodeURIComponent(r.cur)}` : `kind=fx&base=${encodeURIComponent(r.id)}&quote=${encodeURIComponent(r.cur)}`;
      const d = await get(`/api/finance/chart?${qs}&range=${range}`);
      const f = d.points[0][1], l = d.points[d.points.length - 1][1];
      el.innerHTML = svgChart(d.points, r.cur) + `<div class="mk-src">${pct(((l / f) - 1) * 100)} over this period · ${esc(d.source)}, one point per ${esc(d.interval)}.</div>`;
    } catch (e) { el.innerHTML = `<div class="notice warn">${esc(e.message)}.</div>`; }
  }
  function detail(key) {
    const r = rows().find((x) => x.key === key); if (!r) return;
    const dlg = $('mkDlg'), cur = r.cur;
    const stats = r.kind === 'crypto' ? [['Market rank', r.rank ? '#' + r.rank : '–'], ['Market value', r.cap ? money(r.cap, cur).replace(/\.\d+/, '') : '–'], ['24h high', money(r.hi, cur)], ['24h low', money(r.lo, cur)], ['24h volume', big(r.vol)], ['7 days', pct(r.ch7d)]] : [['24h change', pct(r.ch24)], ['Source', esc(r.src)]];
    const al = M.alerts.filter((a) => a.key === key);
    $('mkSheet').innerHTML = `<div class="row"><h3 style="margin:0">${r.img ? `<img src="${esc(r.img)}" alt="" style="width:22px;height:22px;vertical-align:-4px;border-radius:50%"> ` : ''}${esc(r.name)} <span class="mini">${esc(r.sym)}</span></h3><button type="button" class="btn light" data-close aria-label="Close">✕</button></div>
      <div style="font-size:26px;font-weight:900;margin-top:6px">${money(r.price, cur)}</div><div>${r.kind === 'crypto' ? `${pct(r.ch1h)} 1h · ${pct(r.ch24)} 24h` : pct(r.ch24)}</div>
      <div class="mk-ranges" id="mkRanges">${RANGES.map(([k, l]) => `<button type="button" data-range="${k}">${l}</button>`).join('')}</div><div id="mkChart"></div>
      <div class="mk-stats">${stats.map(([k, v]) => `<div><span>${esc(k)}</span><br><b>${v}</b></div>`).join('')}</div>
      <h4 style="margin:12px 0 6px">🔔 Price alert</h4><form class="mk-alert" id="mkAlertForm"><select name="dir"><option value="above">Rises above</option><option value="below">Falls below</option></select><input name="value" type="number" step="any" min="0" required value="${(r.price * 1.05).toPrecision(6)}" aria-label="Price in ${esc(cur)}"><span class="mini">${esc(cur)}</span><button class="btn gold" type="submit">Set alert</button></form>
      <div id="mkAlerts">${al.map((a) => `<div class="item row"><span>${a.dir === 'above' ? 'Above' : 'Below'} ${esc(money(a.value, a.cur))}</span><button type="button" class="btn light" data-rm-alert="${esc(a.id)}">Remove</button></div>`).join('')}</div>
      <div class="mk-src">Alerts are checked on this phone while Aiva is open (crypto every 30 seconds, currencies every 2 minutes). Last update ${esc(time(r.updated))}. Source: ${esc(r.src)}.${r.conv ? ' ' + esc(r.conv.note) : ''}</div>`;
    dlg.hidden = false;
    $('mkRanges').onclick = (e) => { const b = e.target.closest('[data-range]'); if (b) chart(r, b.dataset.range); };
    chart(r, r.kind === 'crypto' ? '1d' : '30d');
    $('mkAlertForm').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target, v = Number(f.value.value); if (!(v > 0)) return;
      M.alerts.push({ id: Math.random().toString(36).slice(2), key, sym: r.sym, dir: f.dir.value, value: v, cur }); store.set('alerts', M.alerts);
      try { if (window.Notification && Notification.permission === 'default') await Notification.requestPermission(); } catch {}
      detail(key);
    };
    $('mkAlerts').onclick = (e) => { const id = e.target.closest('[data-rm-alert]')?.dataset.rmAlert; if (id) { M.alerts = M.alerts.filter((a) => a.id !== id); store.set('alerts', M.alerts); detail(key); } };
  }
  function checkAlerts() {
    const all = rows(), fired = [];
    for (const a of M.alerts) { const r = all.find((x) => x.key === a.key && x.cur === a.cur); if (r && (a.dir === 'above' ? r.price >= a.value : r.price <= a.value)) fired.push([a, r]); }
    if (!fired.length) return;
    M.alerts = M.alerts.filter((a) => !fired.some(([f]) => f.id === a.id)); store.set('alerts', M.alerts);
    for (const [a, r] of fired) {
      const msg = `${a.sym} is ${a.dir === 'above' ? 'above' : 'below'} ${money(a.value, a.cur)}: now ${money(r.price, r.cur)}`;
      try { if (window.Notification && Notification.permission === 'granted') new Notification('Aiva price alert', { body: msg, icon: '/icon-192.png' }); } catch {}
      const b = document.createElement('div'); b.className = 'mk-banner'; b.setAttribute('role', 'alert'); b.textContent = '🔔 ' + msg; document.body.append(b); setTimeout(() => b.remove(), 9000);
    }
  }

  /* ---------- Mount and refresh ---------- */
  function mount() {
    if ($('mkCard')) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
    const card = document.createElement('div'); card.className = 'card mk-card'; card.id = 'mkCard';
    card.innerHTML = `<div class="mk-head"><h3 style="margin:0">📈 Live markets</h3><span class="mk-state" id="mkState" aria-live="polite">● Loading</span></div>
      <div class="mk-tabs" role="tablist">${[['crypto', '₿ Crypto'], ['fx', '💱 Currencies'], ['metal', '🥇 Metals'], ['fav', '★ Favourites'], ['gainers', '▲ Top gainers'], ['losers', '▼ Top losers']].map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${k === M.tab}">${l}</button>`).join('')}</div>
      <input id="mkQ" type="search" placeholder="Search coins, currencies or metals" aria-label="Search markets" style="width:100%;border:1px solid #dbe1eb;border-radius:11px;padding:11px;margin-bottom:6px">
      <div class="mk-list" id="mkList"><div class="empty">Loading…</div></div><div class="mk-src" id="mkSrc"></div>
      <div class="mk-dlg" id="mkDlg" hidden><div class="mk-sheet" id="mkSheet" role="dialog" aria-modal="true" aria-label="Market details"></div></div>`;
    const first = fin.querySelector('#afPrefCard') || fin.querySelector('.card');
    fin.insertBefore(card, first || null);
    card.querySelector('.mk-tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; M.tab = b.dataset.tab; card.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); draw(); };
    $('mkQ').oninput = (e) => { M.q = e.target.value.trim(); draw(); clearTimeout(M.st); if (M.q.length >= 2 && M.tab !== 'fx' && M.tab !== 'metal') M.st = setTimeout(() => search(M.q), 450); };
    $('mkList').onclick = (e) => {
      const f = e.target.closest('[data-fav]'); if (f) { e.stopPropagation(); const k = f.dataset.fav; M.favs.has(k) ? M.favs.delete(k) : M.favs.add(k); store.set('favs', [...M.favs]); draw(); return; }
      const row = e.target.closest('[data-key]'); if (row) detail(row.dataset.key);
    };
    $('mkList').onkeydown = (e) => { if (e.key === 'Enter') { const row = e.target.closest('[data-key]'); if (row) detail(row.dataset.key); } };
    $('mkDlg').onclick = (e) => { if (e.target.id === 'mkDlg' || e.target.closest('[data-close]')) $('mkDlg').hidden = true; };
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('mkDlg').hidden = true; });
    draw();
    const visible = () => document.visibilityState === 'visible' && fin.classList.contains('active');
    const tickCrypto = async () => { await loadCrypto(); draw(); checkAlerts(); };
    const tickFx = async () => { await loadFx(); draw(); checkAlerts(); };
    tickCrypto(); tickFx();
    setInterval(() => { if (visible() || M.alerts.some((a) => a.key.startsWith('crypto:'))) tickCrypto(); }, CRYPTO_MS);
    setInterval(() => { if (visible() || M.alerts.some((a) => !a.key.startsWith('crypto:'))) tickFx(); }, FX_MS);
    setInterval(() => { if (visible()) draw(); }, 15000);
    document.addEventListener('aiva:currency', () => { M.crypto = null; M.fx = null; M.day = null; M.found = null; draw(); tickCrypto(); tickFx(); if (M.q.length >= 2) search(M.q); });
    window.addEventListener('online', () => { tickCrypto(); tickFx(); });
    window.addEventListener('offline', draw);
  }
  window.AivaMarkets = { _state: M, _rows: rows, _detail: detail, _check: checkAlerts };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(mount, 0)); else setTimeout(mount, 0);
})();
