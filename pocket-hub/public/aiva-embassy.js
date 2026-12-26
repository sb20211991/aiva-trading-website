/* Lost passport: the traveller's own embassies and consulates in the country they are in (Emergency section).
   Saved list: /embassies/<nationality>.json (see scripts/build-embassies.mjs). Current contacts: /api/emergency/embassies.
   Values are shown only when a source publishes them; a missing phone number is said to be missing, never guessed. */
(() => {
  const el = (id) => document.getElementById(id), esc = (s) => escapeHTML(String(s ?? ''));
  /* Territories whose passports are issued by another state. */
  const STATE = {}; Object.entries({ GB: 'AI BM IO KY FK GI GG IM JE MS PN SH GS TC VG', US: 'AS GU MP PR UM VI', NL: 'AW CW SX BQ', FR: 'GP MQ GF RE YT NC PF PM WF BL MF TF', DK: 'GL FO', AU: 'NF CX CC HM', NZ: 'TK NU CK', CN: 'HK MO', FI: 'AX', NO: 'SJ BV' })
    .forEach(([s, l]) => l.split(' ').forEach((c) => { STATE[c] = s; }));
  const FINDER = { GB: 'https://www.gov.uk/world/embassies' };
  const TYPE = { embassy: 'Embassy', 'high commission': 'High Commission', 'apostolic nunciature': 'Apostolic Nunciature', 'consulate general': 'Consulate General', consulate: 'Consulate', 'honorary consulate': 'Honorary Consulate', 'representative office': 'Representative office' };
  const ORDER = Object.keys(TYPE), group = (t) => (/consul/.test(t) ? 'c' : 'e');
  const nameOf = (c) => EM_DB?.countries?.[c]?.name || c, dist = (a, b) => emGc(a, b);
  const has = (m) => Number.isFinite(m.lat) && Number.isFinite(m.lon);
  const split = (v) => String(v || '').split(/[;\/]|,(?=\s*[+(0])/).map((s) => s.trim()).filter((s) => s.replace(/\D/g, '').length >= 5);
  const uniq = (list, key) => { const seen = new Set(); return list.filter((x) => { const k = key(x); return k && !seen.has(k) && seen.add(k); }); };
  const get = async (u, ms) => { const r = await fetch(u, { signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  let seq = 0, here = null, listDate = '';
  fetch('/embassies/index.json').then((r) => r.json()).then((d) => { if (d.osmDate) listDate = new Date(d.osmDate).toLocaleDateString([], { dateStyle: 'medium' }); }).catch(() => {});

  const fromRow = ([type, city, lat, lon, phone, email, web, q, osm, name, address, emergency, hours], host) => ({ type, city, lat: lat ?? NaN, lon: lon ?? NaN, phones: split(phone), emergency: split(emergency), emails: email ? [email] : [], web, q, osm: osm ? [osm] : [], name, host, address: address || '', hours: hours || '' });
  function absorb(m, x) {
    m.phones = uniq([...(x.phones || []), ...m.phones], (p) => p.replace(/\D/g, '').slice(-8)); m.emergency = uniq([...(x.emergency || []), ...m.emergency], (p) => p.replace(/\D/g, '').slice(-8));
    m.emails = uniq([...(x.emails || []), ...m.emails], (e) => e.toLowerCase()); m.web = m.web || x.web || ''; m.osm = [...new Set([...m.osm, ...(x.osm || [])])];
    for (const k of ['name', 'city', 'address', 'hours', 'q']) if (!m[k] && x[k]) m[k] = x[k];
    if (!has(m) && has(x)) { m.lat = x.lat; m.lon = x.lon; } return m;
  }
  /* One office mapped twice (building and entrance) becomes one entry. */
  function fold(list) { const out = []; for (const m of list) { const same = out.find((o) => group(o.type) === group(m.type) && has(o) && has(m) && dist(o, m) < 150); if (same) { same.old = same.old && m.old; absorb(same, m); } else out.push(m); } return out; }
  function merge(saved, d, host) {
    let list = saved.map((m) => ({ ...m }));
    for (const w of d.wikidata || []) { const m = list.find((x) => x.q === w.q); if (!m) continue; if (w.closed) { list = list.filter((x) => x !== m); continue; } if (w.web) m.web = w.web; absorb(m, { phones: split(w.phone), emails: w.email ? [w.email] : [] }); }
    const live = new Set((d.osm || []).map((o) => o.osm));
    if (d.live?.osm && live.size) list.forEach((m) => { m.old = !m.q && m.osm.length > 0 && !m.osm.some((i) => live.has(i)); });
    for (const o of d.osm || []) {
      const x = { ...o, osm: [o.osm], phones: split(o.phone), emergency: split(o.emergency), emails: o.email ? [o.email] : [], q: '', host };
      const m = list.find((y) => y.osm.includes(o.osm)) || list.find((y) => group(y.type) === group(o.type) && has(y) && dist(y, o) < 400);
      if (m) { if (o.name) m.name = o.name; absorb(m, x); } else list.push(x);
    }
    return list;
  }
  const sort = (list, from) => list.sort((a, b) => !!a.old - !!b.old || (from ? (has(a) ? dist(from, a) : 1e9) - (has(b) ? dist(from, b) : 1e9) : 0) || (group(a.type) < group(b.type)) - (group(a.type) > group(b.type)) || !!(b.phones.length + b.emails.length) - !!(a.phones.length + a.emails.length) || ORDER.indexOf(a.type) - ORDER.indexOf(b.type));

  function mail(m, nat) {
    const body = `Hello,\n\nI have lost my ${nameOf(nat)} passport and I need an emergency passport or travel document.\n\nFull name:\nDate of birth:\nWhere I am now:\nPhone number:\nDate I need to travel:\nPolice report number (if any):\n\nPlease tell me what to bring, the fee and the earliest appointment.\n\nThank you.`;
    return `mailto:${encodeURIComponent(m.emails[0]).replace('%40', '@')}?subject=${encodeURIComponent('Lost passport: emergency travel document needed')}&body=${encodeURIComponent(body)}`;
  }
  function card(m, nat, from) {
    const title = `${TYPE[m.type]} of ${nameOf(nat)}`, place = [m.city, nameOf(m.host)].filter(Boolean).join(', ');
    const find = `https://www.google.com/search?q=${encodeURIComponent(`${title} ${place} official website phone email lost passport`)}`;
    const links = [...m.emergency.map((p) => `<a class="btn call" href="${esc(emTel(p))}">🆘 Emergency ${esc(p)}</a>`), ...m.phones.slice(0, 3).map((p) => `<a class="btn" href="${esc(emTel(p))}">📞 ${esc(p)}</a>`)];
    if (m.emails[0]) links.push(`<a class="btn light" href="${esc(mail(m, nat))}">✉️ ${esc(m.emails[0])}</a>`);
    if (/^https?:\/\//.test(m.web || '')) links.push(emLink(m.web, 'Official website'));
    if (has(m)) links.push(aivaDirectionsButton({ name: title, lat: m.lat, lon: m.lon }, em.place) || emLink(`https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lon}`, '🗺️ Map'));
    if (!m.phones.length || !m.emails.length || !m.web) links.push(emLink(find, '🔎 Search official contact'));
    return `<div class="item"><i class="em-dot grey"></i><div class="em-body"><div class="item-title">${esc(title)}</div><div class="mini">${esc(place)}${from && has(m) ? ' · ' + emDist(Math.round(dist(from, m))) + ' away' : ''}</div>${m.name ? `<div class="mini">Listed as: ${esc(m.name)}</div>` : ''}${m.address ? `<div class="mini">📍 ${esc(m.address)}</div>` : ''}${m.hours ? `<div class="mini">🕐 Listed hours: ${esc(m.hours)}</div>` : ''}${m.phones.length || m.emergency.length ? '' : '<div class="mini"><b>Phone number not listed in the open data.</b></div>'}${m.old ? '<div class="mini">Not confirmed by the latest check. It may have moved or closed.</div>' : ''}${m.type === 'honorary consulate' ? '<div class="mini">Honorary consulates often cannot issue passports. Call first.</div>' : ''}<div class="em-links">${links.join('')}</div></div></div>`;
  }
  function show(list, nat, host, note, state) {
    const from = here && here.cc === host ? here : null; list = sort(list, from);
    el('embStatus').textContent = note;
    el('embList').innerHTML = list.slice(0, 40).map((m) => card(m, nat, from || (here && m.host !== host ? here : null))).join('') +
      (FINDER[nat] ? `<div class="em-links" style="margin-top:10px">${emLink(FINDER[nat], `Official ${esc(nameOf(nat))} embassy finder`)}</div>` : '') +
      (list.length ? '' : `<div class="em-links">${emLink(`https://www.google.com/search?q=${encodeURIComponent(`${nameOf(nat)} foreign ministry embassy responsible for ${nameOf(host)} emergency contact`)}`, '🔎 Search your foreign ministry')}</div>`);
    el('embSource').innerHTML = `${esc(state)} Sources: Wikidata and © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL). Numbers can change: confirm on the official website before you travel there.`;
  }
  async function find() {
    const nat0 = el('embNat').value, host = el('embHost').value, me = ++seq, nat = STATE[nat0] || nat0;
    if (!nat0 || !host) { el('embStatus').textContent = 'Choose your passport and the country you are in.'; return; }
    try { localStorage.setItem('aiva-emb-nat', nat0); } catch {}
    el('embList').innerHTML = ''; el('embSource').textContent = '';
    if (nat === host || STATE[host] === nat) { el('embStatus').textContent = `You are in ${nameOf(host)}, where your own passport office can help. Embassies are only for travellers abroad.`; return; }
    el('embStatus').textContent = 'Finding your embassy…';
    const key = `aiva-emb-${nat}-${host}`; let file;
    try { file = await get(`/embassies/${nat}.json`, 20000); } catch {
      let kept = null; try { kept = JSON.parse(localStorage.getItem(key)); } catch {}
      if (me !== seq) return;
      if (kept?.list?.length) return show(kept.list.map((m) => ({ ...m, lat: m.lat ?? NaN, lon: m.lon ?? NaN })), nat, host, 'You are offline. This is the list saved on your phone.', `Saved ${new Date(kept.at).toLocaleDateString()}.`);
      el('embStatus').textContent = 'The embassy list could not be loaded. Check your connection and try again.'; return;
    }
    if (me !== seq) return;
    const rows = (h) => (file.missions[h] || []).map((r) => fromRow(r, h)), own = fold(rows(host)), count = (l) => `${l.length} ${l.length === 1 ? 'office' : 'offices'} of ${nameOf(nat)} in ${nameOf(host)}.`;
    if (own.length) show(own, nat, host, count(own) + ' Checking for the latest phone numbers…', 'Saved list.');
    let d = null; try { d = await get(`/api/emergency/embassies?nat=${nat}&in=${host}&q=${own.map((m) => m.q).filter(Boolean).join(',')}`, 45000); } catch {}
    if (me !== seq) return;
    const checked = !!(d && (d.live?.osm || d.live?.wikidata)), list = checked ? fold(merge(own, d, host)) : own;
    const state = d?.live?.osm ? `Checked ${new Date(d.retrieved).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.` : `Saved list${listDate ? ' from ' + listDate : ''}; the live check is not available right now.`;
    if (list.length) { if (checked) try { localStorage.setItem(key, JSON.stringify({ at: d.retrieved, list })); } catch {} return show(list, nat, host, count(list), state); }
    /* No office here: the ones recorded as responsible for this country, otherwise the nearest abroad. */
    const cover = (file.covers[host] || []).flatMap(rows).filter((m) => group(m.type) === 'e');
    if (cover.length) return show(fold(cover), nat, host, `No office of ${nameOf(nat)} is listed in ${nameOf(host)}. These embassies are recorded as responsible for it.`, state);
    let at = here && here.cc === host ? here : null; if (!at) try { at = await get(`/api/emergency/geocode?q=${encodeURIComponent(nameOf(host))}`, 20000); } catch {}
    if (me !== seq) return;
    const near = at ? fold(Object.keys(file.missions).flatMap(rows).filter((m) => has(m) && m.type !== 'honorary consulate')).sort((a, b) => dist(at, a) - dist(at, b)).slice(0, 5) : [];
    show(near, nat, host, `No office of ${nameOf(nat)} is listed in ${nameOf(host)}.` + (near.length ? ' These are the nearest in other countries. Ask them who can help you.' : ' Contact your foreign ministry.'), state);
  }
  async function setup() {
    if (!el('embassyCard')) return;
    el('embFind').onclick = find; el('embLocate').onclick = () => { el('embStatus').textContent = 'Finding your location…'; emLocate(); };
    el('embJump').onclick = (e) => { e.preventDefault(); el('embassyCard').scrollIntoView({ behavior: 'smooth' }); };
    await emLoadNumbers(); if (!EM_DB) { el('embStatus').textContent = 'The country list could not be loaded. Reload Aiva and try again.'; return; }
    let nat = ''; try { nat = localStorage.getItem('aiva-emb-nat') || ''; } catch {}
    el('embNat').innerHTML = emCountryOpts(nat, 'Choose your nationality'); el('embHost').innerHTML = emCountryOpts(here?.cc || '', 'Choose a country');
    for (const c of ['AQ', 'IO']) el('embNat').querySelector(`option[value="${c}"]`)?.remove();
  }
  window.aivaEmbassy = { find, place(p) { here = { lat: p.lat, lon: p.lon, cc: String(p.countryCode || '').toUpperCase() }; if (!here.cc) { if (/Finding your location/.test(el('embStatus').textContent)) el('embStatus').textContent = 'Your country could not be identified. Choose it from the list.'; return; } el('embHost').value = here.cc; if (el('embNat').value) find(); else el('embStatus').textContent = `You are in ${nameOf(here.cc)}. Now choose your nationality.`; } };
  setup();
})();
