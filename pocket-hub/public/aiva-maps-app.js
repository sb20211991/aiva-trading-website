/* Aiva Maps: global vector maps, search, nearby places, directions, turn-by-turn navigation and offline maps.
   Map engine: MapLibre GL JS (self-hosted, loaded only when Maps opens). Map data: © OpenStreetMap contributors,
   tiles from OpenFreeMap (OpenMapTiles schema), terrain from the Terrain Tiles open dataset (AWS Open Data).
   Search: Photon / Nominatim; routes: FOSSGIS OSRM, through /api/maps. Downloaded areas are kept in this device's
   Cache Storage and are read through the "aivaofl" protocol: rendering, search, nearby places and routing then work
   without a connection (the on-device router is in aiva-maps-core.js). Every result says where it came from. */
(() => {
  'use strict';
  const panel = document.getElementById('maps');
  const C = window.AivaMapsCore;
  if (!panel || !C) return;

  /* ---------- Settings and storage ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem('aiva-maps-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('aiva-maps-' + k, JSON.stringify(v)); } catch {} }
  };
  const navLang = (navigator.language || 'en').toLowerCase();
  const guessLabel = navLang.startsWith('zh') ? (/tw|hk|mo|hant/.test(navLang) ? 'zh-Hant' : 'zh-Hans') : C.LABEL_FIELDS[navLang.split('-')[0]] ? navLang.split('-')[0] : 'en';
  const UI_LANGS = { en: 'English', ckb: 'کوردی (سۆرانی)', ar: 'العربية', fa: 'فارسی', tr: 'Türkçe', 'zh-CN': '简体中文', fr: 'Français', de: 'Deutsch', es: 'Español', ru: 'Русский', ja: '日本語', hi: 'हिन्दी' };
  const LABEL_NAMES = { local: 'Local names', en: 'English', ckb: 'Kurdish (Sorani)', ar: 'Arabic', fa: 'Persian', tr: 'Turkish', 'zh-Hans': 'Chinese (Simplified)', 'zh-Hant': 'Chinese (Traditional)', fr: 'French', de: 'German', es: 'Spanish', ru: 'Russian', ja: 'Japanese', ko: 'Korean', hi: 'Hindi', it: 'Italian', pt: 'Portuguese', nl: 'Dutch', pl: 'Polish', uk: 'Ukrainian', he: 'Hebrew', ur: 'Urdu', th: 'Thai', vi: 'Vietnamese', id: 'Indonesian', el: 'Greek', hy: 'Armenian', ka: 'Georgian', az: 'Azerbaijani' };
  const DEFAULTS = { mapLang: guessLabel, bilingual: guessLabel !== 'en', uiLang: 'en', voiceLang: 'en', units: 'auto', theme: 'day', view: 'standard', buildings: true, terrain: false, voice: true, mode: 'car' };
  /* Map views offered in the style selector. Light is the default whatever the phone's appearance setting. */
  const VIEWS = ['standard', 'photo3d', 'satellite', 'hybrid', 'earth', 'globe', 'city3d', 'street', 'terrain', 'night', 'bright', 'minimal', 'dark'];
  const S = {
    set: { ...DEFAULTS, ...store.get('settings', {}) }, map: null, engine: null, styleTheme: null, routes: [], sel: 0, route: null, nav: null, markers: [], here: null,
    hereMarker: null, dest: null, origin: null, tileTemplate: store.get('tile-template', ''), lastSource: 'live', areas: store.get('areas', []), indexes: new Map(),
    ui: null, tpl: null, downloading: null, watch: null, wake: null
  };
  const saveSettings = () => store.set('settings', S.set);
  /* Earlier versions followed sunset ("Automatic"), which turned the whole Maps screen dark in the evening. Everyone
     starts on the light map once; Dark and Automatic stay available in the style selector and settings. */
  if (!store.get('light-default-v1', false)) { S.set.theme = 'day'; store.set('light-default-v1', true); saveSettings(); }
  if (!VIEWS.includes(S.set.view)) S.set.view = 'standard';
  const units = () => (S.set.units !== 'auto' ? S.set.units : /^en-(us|gb)|^my/.test(navLang) ? 'imperial' : 'metric');
  const RTL = new Set(['ar', 'ckb', 'fa', 'ur', 'he']);

  /* ---------- Interface text (English source; other languages through Aiva Translate, cached on this device) ---------- */
  const STR = {
    search: 'Search places or ask Aiva', mic: 'Voice search', go: 'Search', locate: 'My location', layers: 'Map settings', offline: 'Offline maps', d3: '3D view', full: 'Full screen',
    live: 'Live', offlineMap: 'Offline map', downloaded: 'Downloaded area', directions: 'Directions', start: 'Start', preview: 'Preview drive', end: 'End', from: 'From', to: 'To',
    planRoute: 'Plan a route', findRoute: 'Find route', editRoute: 'Edit route', chooseStops: 'Enter a start and a destination.', fromHint: 'Start: place or address', toHint: 'Destination: place or address', travelBy: 'Travel by',
    worksOffline: 'use without internet', offlineChip: 'Offline maps', worksTitle: 'Works without internet in a downloaded area', needsNet: 'Needs internet',
    worksList: 'The map itself, zoomed in to street level|Place and address search, and nearby places|Walk, Drive and Cycle routes, calculated on this phone|Turn-by-turn directions with your location (GPS works without internet)|Spoken directions, where this phone has a voice installed for your language|Bus, train and tram timetables, with a country or region download',
    needsList: 'Live traffic, road closures and live delays|Places outside the areas you downloaded|3D terrain and satellite-style detail|Map updates: tap Update when a newer map is offered',
    homeTitle: 'Aiva Maps', homeSub: 'Directions on foot, by car or by bike, and maps that work without internet.',
    offlineRoutePlaces: 'Search within your downloaded map areas.', noRouteGps: 'Your location is unavailable. Search for a starting point instead.',
    myLocation: 'My location', mapCentre: 'Map centre', car: 'Drive', bike: 'Cycle', foot: 'Walk', routes: 'Routes', steps: 'Steps', fastest: 'Fastest', alt: 'Alternative',
    noRoute: 'No route found.', liveRoute: 'Live route · FOSSGIS OSRM · OpenStreetMap', offlineRoute: 'Offline route, calculated on this device from downloaded map data. One-way streets are respected; turn restrictions, live traffic and closures are not known.',
    searching: 'Searching…', routing: 'Finding routes…', noResults: 'No places found.', liveSearch: 'Live search · OpenStreetMap', offlineSearch: 'Offline search in downloaded areas',
    nearby: 'Nearby', mapData: 'OpenStreetMap map data', mapDataOffline: 'Downloaded OpenStreetMap map data', fromHere: 'away',
    downloadArea: 'Download this map area', downloadHint: 'Saves the visible area (street level, zoom 14) for use without internet: map, place search, nearby places and routing.',
    tooBig: 'This area is too large. Zoom in to a city or region and try again.', estimate: 'About {tiles} map tiles, roughly {mb} MB.', downloading: 'Downloading {done} of {total} tiles…',
    cancel: 'Cancel', delete: 'Delete', update: 'Update', areas: 'Downloaded areas', none: 'No downloaded areas yet.', storage: 'Storage used by this app: {used} of {quota}.',
    saved: 'Saved for offline use: {name} ({mb} MB, {n} searchable places).', updateAvailable: 'Newer map data is available.', settings: 'Map settings',
    mapLang: 'Map labels', bilingual: 'Show local names as well', uiLang: 'Interface language', voiceLang: 'Voice language', unitsL: 'Units', themeL: 'Day / night',
    auto: 'Automatic', day: 'Day', night: 'Night', metric: 'Kilometres', imperial: 'Miles', buildingsL: '3D buildings', terrainL: '3D terrain (online)', voiceL: 'Voice guidance',
    arrived: 'You have arrived.', rerouting: 'Recalculating…', offRoute: 'Off route', remaining: 'remaining', eta: 'Arrival', mute: 'Mute', unmute: 'Unmute',
    noGps: 'Location is not available. Allow location access, or the route starts from the map centre.', noVoice: 'No voice for this language on this device; instructions are shown on screen.',
    weatherHere: 'Weather here', hotelsHere: 'Book hotels in Aiva Search', share: 'Share', saveArea: 'Save area offline', whereami: 'You are here:',
    assistantHint: 'Try: “nearest pharmacy”, “take me to Canton Tower on foot”, “hotels near me”.', simulated: 'Preview: simulated movement along the route',
    meBtn: 'My location', finding: 'Finding your location…', youAreHere: 'You are here', accuracy: 'accurate to about {m}',
    gpsOffline: 'GPS works without internet. This place is outside your downloaded maps, so streets cannot be drawn here: download this area under Offline maps (before you travel).',
    gpsOfflineOk: 'No internet: showing your downloaded map. GPS works without internet.',
    gpsDenied: 'Location is switched off for Aiva. Allow location access in your phone settings (Settings → Privacy → Location), then press My location again.',
    fromYou: 'from you', walkMin: 'about {n} min walk', driveMin: 'about {n} min drive', following: 'Following your location. Move the map to stop.', recenter: 'Recenter', fullRoute: 'View full route', exploring: 'Exploring the map. Navigation continues. Tap Recenter to follow again.',
    mapStyle: 'Map style', offlineOk: 'Works offline in downloaded areas', fromPh: 'From: My location', toPh: 'To: destination, address or landmark', swap: 'Swap start and destination', transitMode: 'Transit',
    v_standard: 'Standard (light)', v_photo3d: 'Photorealistic 3D navigation', v_satellite: 'Satellite', v_hybrid: 'Hybrid', v_city3d: '3D city', v_street: 'Street level', v_terrain: 'Terrain', v_dark: 'Dark',
    vd_standard: 'Clear light map. Works offline in downloaded areas.', vd_photo3d: 'Preferred for navigation: 3D buildings with real heights, terrain and a driver’s-eye camera. Buildings work offline; terrain and imagery need internet.',
    vd_satellite: 'Aerial imagery. Online only.', vd_hybrid: 'Aerial imagery with roads and names. Online only.', vd_city3d: '3D buildings from OpenStreetMap heights. Works offline in downloaded areas.',
    v_earth: 'Earth from space (free satellite)', v_globe: '3D globe', v_night: 'Earth at night', v_bright: 'Bright', v_minimal: 'Minimal',
    vd_earth: 'Free NASA satellite picture of the whole planet; streets appear as you zoom in. Detail to city level, not individual buildings.',
    vd_globe: 'The map as a round 3D Earth you can spin, with NASA satellite colours.', vd_night: 'City lights from space (NASA Black Marble), with names and roads.',
    vd_bright: 'Colourful map with strong road colours.', vd_minimal: 'Calm, pale map that makes routes and pins stand out.',
    freeNasa: 'Free · needs internet', 
    vd_street: 'Tap the map to open street-level photos of that spot. Online only; coverage varies.', vd_terrain: 'Hills, mountains and valleys in 3D. Online only.', vd_dark: 'Dark map for night use.',
    needsImagery: 'Satellite imagery needs a licensed imagery provider, which is not switched on yet. Showing the standard map.', viewOffline: 'This view needs internet. Showing the downloaded map instead.',
    photoNote: 'Built from OpenStreetMap building heights and open terrain data. Photographic 3D city models need a paid licence and are not switched on.',
    streetHere: 'Street-level photos here', openMapillary: 'Open Mapillary street-level photos', openStreetView: 'Open Google Street View', streetNote: 'Opens in a new tab. Coverage depends on where photos have been taken.',
    tapForStreet: 'Tap any spot on the map to see street-level photos.', light: 'Light', autoDayNight: 'Automatic (day and night)',
    lanes: 'Lanes', speed: 'Speed', offlineNoArea: 'You are offline and this place is outside your downloaded areas.', close: 'Close', sources: 'Sources'
  };
  /* Whole countries and regions (aiva-maps-packs.js): its interface text is translated with the rest. */
  const PK = window.AivaMapPacks;
  if (PK) Object.assign(STR, PK.STR, { countries: 'Countries and regions', bgNav: 'Navigating. Directions continue with the screen off.', transit: 'Public transport', noTimetable: 'No downloaded timetable covers this trip. Download the area under Countries and regions, or use Aiva Search online.', noJourney: 'No journey found for this time in the downloaded timetable.', stopsWord: 'stops', change: 'change', changes: 'changes', direct: 'direct', walkAll: 'Walk all the way', departuresNear: 'Next departures near you', timetableNote: 'Planned times from the downloaded timetable (no live delays offline)', offlineGraph: 'Offline route calculated on this device from downloaded road data (speed limits, one-way streets and turn restrictions included; no live traffic)', limit: 'Speed limit' });
  const t = (k, vars = {}) => C.fill((S.ui && S.ui[k]) || STR[k] || k, vars);
  async function translateLines(lines, target) {
    /* Placeholders are swapped for neutral tokens so names and numbers survive translation. */
    const toks = [], enc = lines.map((l) => l.replace(/\{(\w+)\}/g, (m) => { let i = toks.indexOf(m); if (i < 0) { toks.push(m); i = toks.length - 1; } return `X${i}X`; }));
    const res = await fetch('/api/hub-translate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: enc.join('\n'), source: 'en', target }), signal: AbortSignal.timeout(20000) });
    const d = await res.json(); if (!res.ok || !d.translation) throw new Error(d.error || 'translation failed');
    const out = String(d.translation).split('\n').map((s) => s.trim());
    if (out.length !== lines.length) throw new Error('translation line mismatch');
    return out.map((l, i) => {
      const back = l.replace(/X\s*(\d+)\s*X/gi, (_, n) => toks[+n] || '');
      const need = (lines[i].match(/\{\w+\}/g) || []).every((m) => back.includes(m));
      return need ? back : lines[i];
    });
  }
  async function loadDict(kind, lang, src) {
    if (!lang || lang === 'en') return null;
    if (kind === 'tpl' && C.CHINESE_VOICE[lang]) return C.CHINESE_VOICE[lang];
    const key = `${kind}-${lang}-v2`, have = store.get(key, null);
    if (have) return have;
    if (mapOffline()) return null;
    try {
      const keys = Object.keys(src), lines = await translateLines(keys.map((k) => src[k]), lang);
      const dict = Object.fromEntries(keys.map((k, i) => [k, lines[i]])); store.set(key, dict); return dict;
    } catch { return null; }
  }

  /* ---------- Offline-aware loading: one cache for everything downloaded ---------- */
  const CACHE = 'aiva-maps-offline-v1';
  const isTile = (u) => /\/\d+\/\d+\/\d+\.(pbf|png|jpg|webp)(\?|$)/.test(u);
  let missingOffline = 0;
  const mapOffline = () => !navigator.onLine || Date.now() - (S.netFail || 0) < 30000;
  const resourceSignal = (signal) => signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000);
  async function cacheMatch(url) { try { const c = await caches.open(CACHE); return await c.match(url); } catch { return null; } }
  async function cachePut(url, res) { try { const c = await caches.open(CACHE); await c.put(url, res); } catch {} }
  /* Tiles are versioned and never change: cache first. Styles, tile lists, sprites and fonts: network first (stored, so
     maps you have looked at keep their labels offline), cache when offline. */
  async function getResource(url, signal) {
    if (isTile(url)) {
      const fromPack = async () => { const r = PK ? await PK.tileResponse(url) : null; if (r) S.lastSource = 'offline'; return r; };
      /* Some phones (and Android WebViews) still report "online" in airplane mode: after a failed request, downloaded
         maps are used first for 30 s, without waiting for the network each time. */
      const down = mapOffline();
      if (PK && (down || PK.settings.preferOffline)) { const r = await fromPack(); if (r && (r.status === 200 || down)) return r; }
      const hit = await cacheMatch(url);
      if (hit) { S.lastSource = 'offline'; return hit; }
      if (!navigator.onLine) { missingOffline++; throw new Error('offline'); }
      let res;
      try { res = await fetch(url, { signal: resourceSignal(signal) }); if (!res.ok && res.status !== 204) throw new Error('HTTP ' + res.status); }
      catch (e) { if (!signal?.aborted) { S.netFail = Date.now(); paintBadge(); } const r = !signal?.aborted && (await fromPack()); if (r) return r; throw e; }
      S.netFail = 0; S.lastSource = 'live'; return res;
    }
    if (navigator.onLine) {
      try {
        const res = await fetch(url, { signal: resourceSignal(signal) });
        if (res.ok) { cachePut(url, res.clone()); return res; }
      } catch {}
    }
    const hit = await cacheMatch(url); if (hit) return hit;
    throw new Error('Not available offline');
  }
  const viaProtocol = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? 'aivaofl://' + u.slice(8) : u);
  async function protocolHandler(params, abort) {
    const url = 'https://' + params.url.slice('aivaofl://'.length);
    const res = await getResource(url, abort?.signal);
    if (params.type === 'json') {
      const data = await res.json();
      if (Array.isArray(data.tiles)) { if (url === 'https://tiles.openfreemap.org/planet') { S.tileTemplate = data.tiles[0]; store.set('tile-template', S.tileTemplate); } data.tiles = data.tiles.map(viaProtocol); }
      return { data };
    }
    if (res.status === 204) return { data: new ArrayBuffer(0) };
    return { data: await res.arrayBuffer() };
  }

  /* ---------- Map engine ---------- */
  function loadEngine() {
    if (S.engine) return S.engine;
    S.engine = new Promise((resolve, reject) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/maplibre/maplibre-gl.css'; document.head.append(css);
      const js = document.createElement('script'); js.src = '/vendor/maplibre/maplibre-gl.js'; js.async = true;
      js.onload = () => window.maplibregl ? resolve(window.maplibregl) : reject(new Error('Map engine failed to start'));
      js.onerror = () => reject(new Error('The map engine could not be loaded. Check your connection and open Maps again.'));
      document.head.append(js);
    });
    return S.engine;
  }
  const STYLE_URL = { day: 'https://tiles.openfreemap.org/styles/liberty', night: 'https://tiles.openfreemap.org/styles/dark' };
  /* Extra free styles on the same OpenFreeMap tiles (so downloaded areas still draw them once the style has been seen). */
  const ALT_STYLE = { bright: 'https://tiles.openfreemap.org/styles/bright', minimal: 'https://tiles.openfreemap.org/styles/positron' };
  /* Free satellite views of the whole Earth from NASA GIBS (public NASA imagery, free for any use; acknowledgement shown).
     Detail reaches country and city scale only, so the street map fades in as you zoom closer. */
  const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
  const NASA = {
    earth: { tiles: [`${GIBS}/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg`], tileSize: 256, maxzoom: 8, attribution: 'Imagery: NASA Blue Marble, NASA Global Imagery Browse Services (GIBS)' },
    night: { tiles: [`${GIBS}/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`], tileSize: 256, maxzoom: 8, attribution: 'Imagery: NASA Black Marble (VIIRS), NASA Global Imagery Browse Services (GIBS)' }
  };
  const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  function currentTheme(at = null) {
    if (S.set.view === 'dark' || S.set.view === 'night') return 'night';
    if (ALT_STYLE[S.set.view]) return 'day';
    if (S.set.theme !== 'auto') return S.set.theme === 'night' ? 'night' : 'day';
    const c = at || (S.map ? S.map.getCenter() : { lat: 51.5, lng: -0.12 });
    return C.isNight(new Date(), c.lat, c.lng) ? 'night' : 'day';
  }
  /* Which view can be drawn right now: imagery needs its licence and a connection; anything else always draws. */
  const online = () => navigator.onLine && !mapOffline();
  function viewState(v = S.set.view) {
    if (v === 'satellite' || v === 'hybrid') {
      if (!S.cfg?.imagery) return { view: 'standard', note: t('needsImagery') };
      if (!online()) return { view: 'standard', note: t('viewOffline') };
    }
    if (['terrain', 'street', 'earth', 'globe', 'night'].includes(v) && !online()) return { view: v, note: t('viewOffline') };
    return { view: v, note: '' };
  }
  const is3dView = (v = viewState().view) => v === 'photo3d' || v === 'city3d';
  const wantsTerrain = (v = viewState().view) => S.set.terrain || v === 'terrain' || v === 'photo3d';
  /* Licensed providers are configured on the server (see functions/_lib/maps.js); the last answer is kept so the
     selector still knows what is available offline. */
  async function loadConfig() {
    if (!S.cfg) S.cfg = store.get('config', { imagery: null, streetLevel: null, photorealistic: null });
    if (navigator.onLine && !S.cfgFetched) {
      S.cfgFetched = true;
      try { const r = await fetch('/api/maps/config', { signal: AbortSignal.timeout(6000) }); if (r.ok) { S.cfg = await r.json(); store.set('config', S.cfg); } } catch {}
    }
    return S.cfg;
  }
  async function buildStyle(theme) {
    const alt = ALT_STYLE[S.set.view];
    let res;
    if (alt) { try { res = await getResource(alt); } catch { res = null; } }
    if (!res) res = await getResource(STYLE_URL[theme]);
    const style = JSON.parse(JSON.stringify(await res.json()));
    for (const src of Object.values(style.sources || {})) {
      /* Day and night styles must read the same tiles, so one download serves both (the night style points at
         OpenFreeMap's mirror, "backup_planet"). */
      if (src.url && /^https:\/\/tiles\.openfreemap\.org\/backup_planet\b/.test(src.url)) src.url = 'https://tiles.openfreemap.org/planet';
      if (src.url) src.url = viaProtocol(src.url);
      if (Array.isArray(src.tiles)) src.tiles = src.tiles.map(viaProtocol);
    }
    if (typeof style.sprite === 'string') style.sprite = viaProtocol(style.sprite);
    else if (Array.isArray(style.sprite)) style.sprite = style.sprite.map((s) => ({ ...s, url: viaProtocol(s.url) }));
    style.glyphs = viaProtocol(style.glyphs);
    const label = C.labelExpression(S.set.mapLang, S.set.bilingual);
    style.layers = style.layers.filter((l) => l.type !== 'fill-extrusion');
    for (const l of style.layers) {
      const tf = l.layout && l.layout['text-field'];
      if (l.type === 'symbol' && tf && JSON.stringify(tf).includes('name')) l.layout['text-field'] = label;
    }
    /* 3D buildings from OpenStreetMap heights, under the labels. */
    const firstSymbol = style.layers.findIndex((l) => l.type === 'symbol');
    style.layers.splice(firstSymbol < 0 ? style.layers.length : firstSymbol, 0, {
      id: 'am-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14, layout: { visibility: S.set.buildings ? 'visible' : 'none' },
      filter: ['!=', ['get', 'hide_3d'], true],
      paint: { 'fill-extrusion-color': theme === 'night' ? '#2b3446' : ['coalesce', ['get', 'colour'], '#e3ddd3'], 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.82 }
    });
    style.sources['am-dem'] = { type: 'raster-dem', tiles: [viaProtocol(DEM)], encoding: 'terrarium', tileSize: 256, maxzoom: 12, attribution: 'Terrain: Mapzen / AWS Terrain Tiles' };
    const { view } = viewState();
    style.layers.splice(1, 0, { id: 'am-hillshade', type: 'hillshade', source: 'am-dem', layout: { visibility: wantsTerrain(view) ? 'visible' : 'none' }, paint: { 'hillshade-exaggeration': view === 'terrain' ? 0.55 : 0.35, 'hillshade-shadow-color': theme === 'night' ? '#000' : '#5a5a5a' } });
    applyViewToStyle(style, view, theme);
    S.styleTheme = theme; S.styleView = view;
    return style;
  }
  /* Map views on top of the OpenMapTiles style: realistic 3D buildings, licensed aerial imagery, street-level coverage. */
  function applyViewToStyle(style, view, theme) {
    const b3d = style.layers.find((l) => l.id === 'am-3d');
    b3d.layout.visibility = S.set.buildings || is3dView(view) ? 'visible' : 'none';
    if (is3dView(view) && theme !== 'night') {
      /* OpenStreetMap colours where mapped; otherwise stone and glass tones that deepen with height, lit from above. */
      b3d.paint['fill-extrusion-color'] = ['coalesce', ['get', 'colour'], ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#ece5d8', 12, '#e2d9ca', 40, '#d3d6dc', 120, '#bac7d6', 300, '#a9b9cc']];
      b3d.paint['fill-extrusion-opacity'] = 0.96; b3d.paint['fill-extrusion-vertical-gradient'] = true; b3d.minzoom = 13;
    }
    const img = S.cfg?.imagery;
    if (img && (view === 'satellite' || view === 'hybrid' || (view === 'photo3d' && online()))) {
      style.sources['am-sat'] = { type: 'raster', tiles: img.tiles, tileSize: img.tileSize || 256, maxzoom: img.maxzoom || 19, attribution: img.attribution };
      const keep = (l) => l.id === 'am-3d' && view === 'photo3d' || l.type === 'symbol' && view !== 'satellite' || l.type === 'line' && view !== 'satellite' && /transportation|boundary/.test(l['source-layer'] || '');
      for (const l of style.layers) {
        if (l.type === 'background' || l.id === 'am-hillshade') continue;
        if (!keep(l)) { l.layout = { ...(l.layout || {}), visibility: 'none' }; continue; }
        if (l.type === 'line') l.paint = { ...(l.paint || {}), 'line-opacity': 0.7 };
        if (l.type === 'symbol') l.paint = { ...(l.paint || {}), 'text-color': '#ffffff', 'text-halo-color': '#000000b3', 'text-halo-width': 1.4 };
      }
      style.layers.splice(1, 0, { id: 'am-sat', type: 'raster', source: 'am-sat', paint: { 'raster-fade-duration': 150 } });
    }
    const nasa = view === 'globe' ? NASA.earth : NASA[view];
    if (nasa && online()) {
      style.sources['am-nasa'] = { type: 'raster', tiles: nasa.tiles, tileSize: nasa.tileSize, maxzoom: nasa.maxzoom, attribution: nasa.attribution };
      /* Under roads and names; fades out from zoom 9 to 12 so streets take over close up. */
      const at = style.layers.findIndex((l) => l.type === 'line' && /transportation/.test(l['source-layer'] || ''));
      style.layers.splice(at < 0 ? style.layers.length : at, 0, { id: 'am-nasa', type: 'raster', source: 'am-nasa', paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 9, view === 'night' ? 0.95 : 1, 12, 0], 'raster-fade-duration': 150 } });
    }
    style.projection = { type: view === 'globe' ? 'globe' : 'mercator' };
    const sl = S.cfg?.streetLevel;
    if (sl && view === 'street' && online()) {
      style.sources['am-mly'] = { type: 'vector', tiles: sl.tiles, minzoom: 6, maxzoom: 14, attribution: '<a href="https://www.mapillary.com" target="_blank" rel="noopener">Mapillary</a>' };
      style.layers.push({ id: 'am-mly-seq', type: 'line', source: 'am-mly', 'source-layer': 'sequence', minzoom: 6, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#05cb63', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1, 16, 4], 'line-opacity': 0.8 } });
      style.layers.push({ id: 'am-mly-img', type: 'circle', source: 'am-mly', 'source-layer': 'image', minzoom: 15, paint: { 'circle-color': '#05cb63', 'circle-radius': 4, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
    }
  }
  function addOverlays() {
    const m = S.map;
    if (!m.getSource('am-route')) m.addSource('am-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const before = m.getLayer('am-3d') ? undefined : undefined;
    if (!m.getLayer('am-route-alt')) m.addLayer({ id: 'am-route-alt', type: 'line', source: 'am-route', filter: ['!=', ['get', 'sel'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#8a96ab', 'line-width': 6, 'line-opacity': 0.75 } }, before);
    if (!m.getLayer('am-route-case')) m.addLayer({ id: 'am-route-case', type: 'line', source: 'am-route', filter: ['==', ['get', 'sel'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0b3d91', 'line-width': 10 } }, before);
    if (!m.getLayer('am-route-line')) m.addLayer({ id: 'am-route-line', type: 'line', source: 'am-route', filter: ['==', ['get', 'sel'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['get', 'offline'], '#c98a1a', '#2f7bf6'], 'line-width': 6 } }, before);
    drawRoutes();
    applyTerrain();
    /* A soft sky behind tilted 3D views. */
    try { m.setProjection?.({ type: viewState().view === 'globe' ? 'globe' : 'mercator' }); } catch {}
    try { m.setSky(is3dView() || ['terrain', 'globe'].includes(viewState().view) ? (S.styleTheme === 'night' ? { 'sky-color': '#0b1430', 'horizon-color': '#24324f', 'fog-color': '#18202e', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.7 } : { 'sky-color': '#8fc2f2', 'horizon-color': '#e4eef8', 'fog-color': '#f2f5f9', 'sky-horizon-blend': 0.55, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75 }) : undefined); } catch {}
  }
  function applyTerrain() {
    if (!S.map) return;
    try { S.map.setTerrain(wantsTerrain() && navigator.onLine ? { source: 'am-dem', exaggeration: viewState().view === 'terrain' ? 1.6 : 1.3 } : null); } catch {}
  }
  async function setTheme(force, rebuild = false) {
    const theme = force || currentTheme();
    if (!S.map || (!rebuild && theme === S.styleTheme && viewState().view === S.styleView)) return;
    const style = await buildStyle(theme);
    S.map.setStyle(style, { diff: false });
    S.map.once('style.load', addOverlays);
    paintBadge();
  }
  /* One map at a time: callers arriving while it is still loading share the same start-up. */
  let mapStarting = null;
  function ensureMap() {
    if (S.map) return Promise.resolve(S.map);
    if (!mapStarting) mapStarting = createMap().finally(() => { mapStarting = null; });
    return mapStarting;
  }
  /* Maps are drawn with WebGL. Some in-app browsers, old phones and locked-down computers switch it off: say so
     plainly instead of showing the engine's technical error. */
  function webglOk() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } }
  async function createMap() {
    if (!webglOk()) throw new Error('This browser cannot draw maps because 3D graphics (WebGL) is switched off. Open Aiva in Chrome or Safari, or turn on hardware acceleration in your browser settings. Search, directions, offline downloads and turn-by-turn instructions still work.');
    const lib = await loadEngine();
    try { lib.addProtocol('aivaofl', protocolHandler); } catch {}
    try { if (lib.getRTLTextPluginStatus?.() === 'unavailable') lib.setRTLTextPlugin('/vendor/maplibre/mapbox-gl-rtl-text.js', true); } catch {}
    const last = store.get('view', { center: [-0.1276, 51.5072], zoom: 12 });
    await loadConfig();
    const style = await buildStyle(currentTheme({ lat: last.center[1], lng: last.center[0] }));
    const map = new lib.Map({ container: el('amMap'), style, center: last.center, zoom: last.zoom, maxPitch: 75, dragRotate: true, touchZoomRotate: true, touchPitch: true, pitchWithRotate: true, keyboard: true, doubleClickZoom: true, renderWorldCopies: true, fadeDuration: 150, attributionControl: { compact: true },
      localIdeographFontFamily: "'PingFang SC','Hiragino Sans GB','Noto Sans CJK SC','Microsoft YaHei','Noto Sans SC',sans-serif" });
    S.map = map;
    map.addControl(new lib.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new lib.ScaleControl({ unit: units() }), 'bottom-left');
    map.on('load', () => { addOverlays(); panel.dataset.mapReady = '1'; });
    /* Any camera move started by the person (pinch, drag, rotate, tilt, wheel, zoom buttons, keyboard) pauses GPS follow.
       Moves made by Aiva itself carry no originalEvent, so they never pause it. */
    for (const ev of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart', 'movestart']) map.on(ev, (e) => { if (e && e.originalEvent) pauseFollow(); });
    /* While a finger or mouse button is down, GPS never moves the camera, so it cannot fight a gesture in progress. */
    const cc = map.getCanvasContainer?.() || map.getCanvas?.() || el('amMap'), down = (e) => { S.camGesture = true; if (e.touches && e.touches.length > 1) pauseFollow(); }, up = (e) => { if (!e.touches || !e.touches.length) S.camGesture = false; };
    cc.addEventListener('touchstart', down, { passive: true }); cc.addEventListener('touchend', up, { passive: true }); cc.addEventListener('touchcancel', up, { passive: true });
    cc.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') S.camGesture = true; }); window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') S.camGesture = false; });
    map.on('moveend', () => { const c = map.getCenter(); store.set('view', { center: [+c.lng.toFixed(5), +c.lat.toFixed(5)], zoom: +map.getZoom().toFixed(2) }); paintBadge(); });
    map.on('click', 'am-route-alt', (e) => { const i = e.features?.[0]?.properties?.i; if (Number.isInteger(i)) selectRoute(i); });
    map.on('click', (e) => { if (S.set.view === 'street' && !S.nav && !e.originalEvent?.defaultPrevented) streetSheet({ lat: e.lngLat.lat, lon: e.lngLat.lng }); });
    map.on('contextmenu', (e) => placeCard({ name: `${e.lngLat.lat.toFixed(5)}, ${e.lngLat.lng.toFixed(5)}`, lat: e.lngLat.lat, lon: e.lngLat.lng, label: '' }));
    setInterval(() => { if (S.set.theme === 'auto') setTheme(); }, 5 * 60000);
    return map;
  }

  /* ---------- UI ---------- */
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CSS = `
  .am{position:relative;height:min(78vh,820px);min-height:460px;border-radius:18px;overflow:hidden;background:#dfe5ee;box-shadow:0 6px 22px #0b17341a}
  .am.am-full{position:fixed;inset:0;height:auto;border-radius:0;z-index:60}
  .am .am-map,.am .am-map.maplibregl-map{position:absolute;inset:0;width:100%;height:100%}
  .am-top{position:absolute;top:10px;left:10px;right:10px;z-index:3;display:flex;flex-direction:column;gap:8px;pointer-events:none}
  .am-top>*{pointer-events:auto}
  .am-search{display:flex;gap:6px;background:#fff;border-radius:14px;padding:6px;box-shadow:0 4px 16px #0b173426;max-width:620px}
  .am-search input{flex:1;min-width:0;border:0;outline:0;padding:10px;font-size:16px;background:transparent;color:#17223c}
  .am-ib{min-width:44px;min-height:44px;border:0;border-radius:11px;background:#eef1f7;color:#1c2b4e;font-size:18px;display:grid;place-items:center}
  .am-ib:focus-visible,.am-chip:focus-visible,.am-btn:focus-visible{outline:3px solid #e8bc68;outline-offset:2px}
  .am-rt{position:relative;background:#fff;border-radius:16px;padding:8px;box-shadow:0 4px 16px #0b173426;max-width:620px;display:grid;grid-template-columns:minmax(0,1fr) 44px;gap:6px 6px;color:#17223c}
  .am-rf{display:flex;align-items:center;gap:6px;background:#f3f5f9;border-radius:12px;padding:2px 4px 2px 10px;min-width:0;grid-column:1}
  .am-rf input{flex:1;min-width:0;border:0;outline:0;padding:10px 4px;font-size:16px;background:transparent;color:#17223c}
  .am-rf input::placeholder{color:#5d6a80}
  .am-dot{font-size:12px;line-height:1}.am-dot.from{color:#2f7bf6}.am-dot.to{color:#d93a3a}
  .am-swap{grid-column:2;grid-row:1/span 2;border:0;border-radius:12px;background:#eef1f7;color:#1c2b4e;font-size:20px;min-height:44px}
  .am-rbar{grid-column:1/-1;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  .am-rbar .am-seg{flex:1 1 auto;display:grid;grid-template-columns:repeat(4,1fr);min-width:0}.am-rbar .am-seg button{padding:6px 4px;font-size:13px;min-height:40px;color:#1c2b4e}
  .am-rbar .am-find{flex:1 0 auto;width:auto;min-height:44px;font-size:15px}
  .am-ib.sm{min-width:40px;min-height:40px;background:transparent}
  .am-sugg{grid-column:1/-1;max-height:min(42vh,320px);overflow:auto;border-top:1px solid #e8ebf0}
  .am-sugg[hidden]{display:none}
  .am-views{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .am-view{border:2px solid #e3e8f0;background:#fff;border-radius:14px;padding:10px;text-align:start;color:#17223c;min-height:44px;display:grid;gap:3px}
  .am-view[aria-pressed=true]{border-color:#2f7bf6;box-shadow:0 0 0 3px #2f7bf633}.am-view b{font-size:14px}.am-view small{color:#53617a;font-size:12px;line-height:1.35}
  .am-view .tag{font-size:11px;font-weight:800;color:#12805d}.am-view .tag.no{color:#a2620d}
  .am-note{background:#fff6e8;color:#6d4a10;border-radius:10px;padding:8px 10px;font-size:12px;margin:8px 0}
  .am-mebtn{position:absolute;left:10px;top:calc(var(--am-top,122px) + 18px);z-index:3;border:0;border-radius:99px;background:#2f7bf6;color:#fff;font-weight:800;font-size:15px;padding:0 16px;min-height:44px;box-shadow:0 4px 14px #0b173440;display:flex;align-items:center;gap:6px}
  .am-mebtn[aria-busy=true]{opacity:.75}.am-mebtn:focus-visible{outline:3px solid #e8bc68;outline-offset:2px}
  .am-badge{margin-top:54px}
  .am-acc{border-radius:50%;background:#2f7bf622;border:1px solid #2f7bf655;pointer-events:none}
  .am.am-navigating .am-mebtn{display:none}
  .am.am-navigating .am-top{display:none}.am.am-navigating .am-ctl,.am.am-navigating .am-badge{top:150px}
  .am-chips{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;max-width:100%;padding-bottom:2px}
  .am-chip{flex:none;border:0;border-radius:99px;background:#fff;color:#1c2b4e;padding:8px 12px;font-size:13px;font-weight:700;box-shadow:0 2px 8px #0b17341f;min-height:36px}
  .am-ctl{position:absolute;right:10px;top:calc(var(--am-top,122px) + 18px);z-index:3;display:flex;flex-direction:column;gap:8px}
  .am-ctl .am-ib{background:#fff;box-shadow:0 3px 12px #0b173426}
  .am-ctl .am-ib[aria-pressed=true]{background:#1c2b4e;color:#fff}
  .am-badge{position:absolute;left:10px;top:calc(var(--am-top,122px) + 18px);z-index:3;background:#fff;border-radius:99px;padding:6px 10px;font-size:12px;font-weight:800;box-shadow:0 2px 8px #0b17341f;color:#12805d}
  .am-badge.off{color:#a2620d}
  .am-sheet{position:absolute;left:10px;right:10px;bottom:10px;z-index:4;max-height:52%;overflow:auto;background:#fff;border-radius:16px;box-shadow:0 8px 28px #0b173433;padding:14px;max-width:560px}
  .am-sheet[hidden]{display:none}
  .am-sheet h4{margin:0 0 8px;font-size:16px}
  .am-x{float:right;border:0;background:#eef1f7;border-radius:9px;min-width:36px;min-height:36px}
  .am-li{display:flex;gap:10px;align-items:flex-start;padding:10px 4px;border-bottom:1px solid #e8ebf0;width:100%;text-align:start;background:none;border-left:0;border-right:0;border-top:0;color:inherit}
  .am-li b{display:block}.am-li small{color:#627089}
  .am-src{font-size:11px;color:#627089;margin-top:8px}
  .am-btn{border:0;border-radius:11px;padding:10px 14px;font-weight:750;background:#1c2b4e;color:#fff;min-height:44px}
  .am-btn.light{background:#eef1f7;color:#1c2b4e}.am-btn.gold{background:#e8bc68;color:#1b2944}
  .am-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}
  .am-seg{display:inline-flex;background:#eef1f7;border-radius:11px;padding:3px}
  .am-seg button{border:0;background:none;border-radius:9px;padding:8px 12px;font-weight:700;min-height:38px}
  .am-seg button[aria-pressed=true]{background:#fff;box-shadow:0 1px 4px #0002}
  .am-nav{position:absolute;top:10px;left:10px;right:10px;z-index:5;background:#0f5132;color:#fff;border-radius:16px;padding:12px 14px;box-shadow:0 8px 24px #0006;max-width:620px}
  .am-nav[hidden]{display:none}
  .am-nav .big{display:flex;gap:12px;align-items:center}.am-nav .arrow{font-size:40px;line-height:1;min-width:46px;text-align:center}
  .am-nav .dist{font-size:26px;font-weight:900}.am-nav .ins{font-size:17px;font-weight:700;line-height:1.3}
  .am-lanes{display:flex;gap:4px;margin-top:8px}.am-lanes span{background:#ffffff26;border-radius:6px;padding:3px 7px;font-size:20px;opacity:.45}.am-lanes span.on{opacity:1;background:#fff;color:#0f5132}
  .am-navbar{position:absolute;left:10px;right:10px;bottom:10px;z-index:5;background:#fff;border-radius:16px;padding:10px 14px;display:flex;gap:12px;align-items:center;justify-content:space-between;box-shadow:0 6px 22px #0004;max-width:620px}
  .am-navbar[hidden]{display:none}.am-navbar b{font-size:18px}
  .am-speed{min-width:58px;height:58px;border-radius:50%;border:4px solid #1c2b4e;display:grid;place-items:center;font-weight:900;background:#fff;color:#1c2b4e;line-height:1;text-align:center;font-size:18px}
  .am-prog{height:6px;background:#e8ebf0;border-radius:6px;overflow:hidden;margin-top:8px}.am-prog i{display:block;height:100%;background:#2f7bf6;width:0}
  .am-camctl{position:absolute;left:10px;bottom:96px;z-index:5;display:flex;gap:8px;flex-wrap:wrap;pointer-events:none}
  .am-camctl>*{pointer-events:auto}.am-camctl [hidden]{display:none}
  .am-camctl .am-btn{box-shadow:0 4px 14px #0b173440}
  .am-recenter{background:#2f7bf6!important;color:#fff!important}
  .am:not(.am-navigating) .am-camctl{bottom:20px}
  .am-planner{display:grid;gap:8px}
  .am-plan-modes{display:grid!important;grid-template-columns:repeat(3,1fr)}.am-plan-modes button{min-height:46px;font-size:16px}
  .am-find{min-height:50px;font-size:17px;width:100%}
  .am-link{background:none;border:0;padding:8px 2px;color:#2f7bf6;font:inherit;font-weight:700;text-align:start;cursor:pointer;min-height:44px}
  .am-works{margin:6px 0 2px;padding-inline-start:20px;line-height:1.55}.am-works.no{opacity:.8}
  .am-endpoint{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:end}
  .am-endpoint label{display:grid;gap:4px;font-weight:700}.am-endpoint input{width:100%;min-width:0;min-height:44px;padding:8px;border:1px solid #929fb3;border-radius:10px;font:inherit;font-size:16px;background:transparent;color:inherit}
  .am-endpoint-results{max-height:150px;overflow:auto}.am-endpoint-results:empty{display:none}
  .am-field{display:flex;flex-direction:column;gap:4px;margin:8px 0}.am-field select{padding:9px;border-radius:10px;border:1px solid #dbe1eb;min-height:42px}
  .am-me{width:22px;height:22px;border-radius:50%;background:#2f7bf6;border:3px solid #fff;box-shadow:0 0 0 6px #2f7bf633}
  .am-pin{font-size:24px;filter:drop-shadow(0 2px 2px #0005);cursor:pointer}
  .am[data-theme=night] .am-sheet,.am[data-theme=night] .am-search,.am[data-theme=night] .am-chip,.am[data-theme=night] .am-ctl .am-ib,.am[data-theme=night] .am-badge,.am[data-theme=night] .am-navbar{background:#18202e;color:#e8edf7}
  .am[data-theme=night] .am-rt,.am[data-theme=night] .am-view{background:#18202e;color:#e8edf7}.am[data-theme=night] .am-rf{background:#252f42}.am[data-theme=night] .am-rf input,.am[data-theme=night] .am-rbar .am-seg button{color:#e8edf7}.am[data-theme=night] .am-rf input::placeholder{color:#aab6ca}
  .am[data-theme=night] .am-search input{color:#e8edf7}.am[data-theme=night] .am-ib{background:#252f42;color:#e8edf7}.am[data-theme=night] .am-li small,.am[data-theme=night] .am-src{color:#9aa7bd}
  @media(max-width:540px){.am{height:calc(100dvh - 150px);min-height:520px;border-radius:14px}.am-ctl{z-index:5}.am-sheet{right:62px}.am-ctl .am-ib{min-width:44px;min-height:44px}.am-rt{padding:6px}.am-rf input{padding:8px 2px}.am-views{grid-template-columns:1fr}.am-sheet{max-height:58%}.am-nav .dist{font-size:22px}}
  @media(prefers-reduced-motion:reduce){.am *{transition:none!important}}`;

  const CHIPS = ['hotel', 'restaurant', 'cafe', 'supermarket', 'mall', 'hospital', 'pharmacy', 'fuel', 'ev', 'parking', 'airport', 'rail', 'metro', 'tram', 'bus', 'attraction', 'toilets', 'police', 'atm', 'ferry'];
  const TOP_MODES = [['foot', '🚶'], ['car', '🚗'], ['bike', '🚲'], ['transit', '🚆']];
  const topMode = () => S.topMode || (['foot', 'car', 'bike'].includes(S.set.mode) ? S.set.mode : 'car');
  function render() {
    if (!document.getElementById('am-css')) { const st = document.createElement('style'); st.id = 'am-css'; st.textContent = CSS; document.head.append(st); }
    const dir = RTL.has(S.set.uiLang) ? 'rtl' : 'ltr';
    panel.innerHTML = `<div class="am" id="amRoot" dir="${dir}" lang="${esc(S.set.uiLang)}">
      <div class="am-map" id="amMap" role="region" aria-label="Aiva Maps"></div>
      <div class="am-top">
        <div class="am-rt" id="amRoute">
          <div class="am-rf"><span class="am-dot from" aria-hidden="true">●</span><input id="amFrom" type="search" autocomplete="off" enterkeyhint="next" placeholder="${esc(t('fromPh'))}" aria-label="${esc(t('from'))}">
            <button type="button" class="am-ib sm" id="amFromGps" aria-label="${esc(t('myLocation'))}" title="${esc(t('myLocation'))}">📍</button></div>
          <button type="button" class="am-swap" id="amSwap" aria-label="${esc(t('swap'))}" title="${esc(t('swap'))}">⇅</button>
          <form class="am-rf" id="amForm" role="search"><span class="am-dot to" aria-hidden="true">●</span><input id="amQ" type="search" autocomplete="off" enterkeyhint="search" placeholder="${esc(t('toPh'))}" aria-label="${esc(t('to'))}">
            <button type="button" class="am-ib sm" id="amMic" aria-label="${esc(t('mic'))}">🎤</button></form>
          <div class="am-rbar"><div class="am-seg" id="amModes" role="group" aria-label="${esc(t('travelBy'))}">${TOP_MODES.map(([m, icon]) => `<button type="button" data-top-mode="${m}" aria-pressed="${m === topMode()}">${icon} ${esc(t(m === 'transit' ? 'transitMode' : m))}</button>`).join('')}</div>
            <button type="button" class="am-btn gold am-find" id="amFind">${esc(t('findRoute'))}</button></div>
          <div class="am-sugg" id="amSugg" hidden aria-live="polite"></div>
        </div>
        <div class="am-chips" id="amChips"><button type="button" class="am-chip" id="amPlan">🧭 ${esc(t('planRoute'))}</button><button type="button" class="am-chip" id="amOffChip">⬇️ ${esc(t('offlineChip'))}</button>${CHIPS.map((id) => { const c = C.CATEGORIES.find((x) => x.id === id); return `<button type="button" class="am-chip" data-cat="${id}">${c.icon} ${esc(t('cat_' + id) !== 'cat_' + id ? t('cat_' + id) : c.label)}</button>`; }).join('')}</div>
      </div>
      <button type="button" class="am-mebtn" id="amMe" aria-label="${esc(t('meBtn'))}">📍 ${esc(t('meBtn'))}</button>
      <div class="am-badge" id="amBadge" aria-live="polite">● ${esc(t('live'))}</div>
      <div class="am-ctl">
        <button type="button" class="am-ib" id="amLocate" aria-label="${esc(t('locate'))}" title="${esc(t('locate'))}">📍</button>
        <button type="button" class="am-ib" id="amStyle" aria-label="${esc(t('mapStyle'))}" title="${esc(t('mapStyle'))}">🗺️</button>
        <button type="button" class="am-ib" id="am3d" aria-pressed="false" aria-label="${esc(t('d3'))}" title="${esc(t('d3'))}">🏙️</button>
        <button type="button" class="am-ib" id="amOff" aria-label="${esc(t('offline'))}" title="${esc(t('offline'))}">⬇️</button>
        <button type="button" class="am-ib" id="amSet" aria-label="${esc(t('layers'))}" title="${esc(t('layers'))}">⚙️</button>
        <button type="button" class="am-ib" id="amFull" aria-pressed="false" aria-label="${esc(t('full'))}" title="${esc(t('full'))}">⛶</button>
      </div>
      <div class="am-nav" id="amNav" hidden aria-live="assertive"><div class="big"><div class="arrow" id="amArrow">↑</div><div><div class="dist" id="amDist"></div><div class="ins" id="amIns"></div></div></div><div class="am-lanes" id="amLanes"></div><div class="mini" id="amThen" style="opacity:.85;margin-top:6px;font-size:13px"></div></div>
      <div class="am-navbar" id="amNavBar" hidden><div class="am-speed" id="amSpeed" aria-label="${esc(t('speed'))}">–</div><div style="flex:1;min-width:0"><b id="amEta"></b><div class="mini" id="amRemain"></div><div class="am-prog"><i id="amProg"></i></div><div class="mini" id="amNavNote" role="status"></div></div>
        <button type="button" class="am-ib" id="amMute" aria-label="${esc(t('mute'))}">🔊</button><button type="button" class="am-btn" id="amEnd">${esc(t('end'))}</button></div>
      <div class="am-camctl"><button type="button" class="am-btn am-recenter" id="amRecenter" hidden aria-label="${esc(t('recenter'))}">➤ ${esc(t('recenter'))}</button><button type="button" class="am-btn light" id="amOverview" hidden aria-label="${esc(t('fullRoute'))}">🗺️ ${esc(t('fullRoute'))}</button></div>
      <div class="am-sheet" id="amSheet" hidden role="dialog" aria-label="${esc(t('settings'))}"></div>
    </div>`;
    bindUI();
    const top = panel.querySelector('.am-top');
    if (window.ResizeObserver && top) new ResizeObserver(() => el('amRoot')?.style.setProperty('--am-top', `${top.offsetHeight}px`)).observe(top);
  }
  function sheet(html, label = '') {
    const s = el('amSheet'); s.hidden = false; s.setAttribute('aria-label', label || 'Aiva Maps');
    s.innerHTML = `<button type="button" class="am-x" data-close aria-label="${esc(t('close'))}">✕</button>${html}`;
    s.querySelector('[data-close]').onclick = () => { s.hidden = true; };
    return s;
  }
  function paintBadge() {
    const b = el('amBadge'); if (!b) return;
    const off = mapOffline(), inArea = S.map && areaCovering(S.map.getCenter());
    b.className = 'am-badge' + (off ? ' off' : '');
    b.textContent = off ? `● ${t('offlineMap')}` : inArea ? `● ${t('live')} · ${t('downloaded')}` : `● ${t('live')}`;
    const root = el('amRoot'); if (root) root.dataset.theme = S.styleTheme || 'day';
  }
  function areaCovering(c) { return S.areas.find((a) => c.lng >= a.bbox[0] && c.lng <= a.bbox[2] && c.lat >= a.bbox[1] && c.lat <= a.bbox[3]) || PK?.covering(c.lng, c.lat); }

  /* ---------- Markers ---------- */
  function clearMarkers() { S.markers.forEach((m) => m.remove()); S.markers = []; }
  function pin(p, icon = '📍', onClick) {
    const lib = window.maplibregl; if (!lib || !S.map) return;
    const d = document.createElement('div'); d.className = 'am-pin'; d.textContent = icon; d.title = p.name || ''; d.setAttribute('role', 'button'); d.setAttribute('aria-label', p.name || 'Place');
    if (onClick) d.addEventListener('click', (e) => { e.stopPropagation(); onClick(p); });
    const m = new lib.Marker({ element: d, anchor: 'bottom' }).setLngLat([p.lon, p.lat]).addTo(S.map); S.markers.push(m); return m;
  }
  function showHere(p, heading = null) {
    const lib = window.maplibregl; if (!lib || !S.map || !p) return;
    if (!S.hereMarker) { const d = document.createElement('div'); d.className = 'am-me'; d.setAttribute('aria-label', t('myLocation')); S.hereMarker = new lib.Marker({ element: d, rotationAlignment: 'map' }).setLngLat([p.lon, p.lat]).addTo(S.map); }
    S.hereMarker.setLngLat([p.lon, p.lat]);
  }

  /* ---------- Location ---------- */
  function locate(timeout = 12000) {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition((pos) => { S.here = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy }; showHere(S.here); resolve(S.here); },
        () => resolve(null), { enableHighAccuracy: true, timeout, maximumAge: 30000 });
    });
  }
  const center = () => { const c = S.map.getCenter(); return { lat: c.lat, lon: c.lng }; };
  const distLabel = (m) => { const u = units(); if (u === 'imperial') return m < 300 * 0.9144 ? `${Math.round(m / 0.9144 / 10) * 10} yd` : `${(m / 1609.344).toFixed(1)} mi`; return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`; };

  /* ---------- Search ---------- */
  const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  async function areaIndex(a) {
    if (S.indexes.has(a.id)) return S.indexes.get(a.id);
    const r = await cacheMatch(`https://aiva-maps.offline/index/${a.id}.json`); const idx = r ? await r.json() : [];
    S.indexes.set(a.id, idx); return idx;
  }
  async function offlineSearch(q, near) {
    const n = norm(q); if (!n) return [];
    const out = [];
    for (const a of S.areas) for (const it of await areaIndex(a)) {
      const hay = norm(it.n + ' ' + (it.a || ''));
      const pos = hay.indexOf(n); if (pos < 0) continue;
      out.push({ name: it.n, label: [it.a && it.a !== it.n ? it.a.split('|')[0] : '', it.c].filter(Boolean).join(' · '), lat: it.y, lon: it.x, kind: it.c, offline: true, score: (pos === 0 ? 0 : 1) + (near ? C.haversine([near.lon, near.lat], [it.x, it.y]) / 50000 : 0) });
    }
    if (PK) try { out.push(...(await PK.search(q, near))); } catch {}
    return out.sort((a, b) => a.score - b.score).slice(0, 12);
  }
  async function liveSearch(q, near) {
    const qs = new URLSearchParams({ q, lang: S.set.uiLang });
    if (near) { qs.set('lat', near.lat.toFixed(3)); qs.set('lon', near.lon.toFixed(3)); }
    const r = await fetch('/api/maps/search?' + qs, { signal: AbortSignal.timeout(15000) }); const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Search failed'); return d.results || [];
  }
  async function findPlaces(q) {
    const near = S.map ? center() : null;
    let results = [], offline = mapOffline();
    if (!offline) { try { results = await liveSearch(q, near); } catch { offline = true; } }
    if (offline || !results.length) { const off = await offlineSearch(q, near); if (off.length) { results = off; offline = true; } }
    return { results, offline };
  }
  function listResults(results, title, source) {
    clearMarkers();
    const s = sheet(`<h4>${esc(title)}</h4>${results.length ? results.map((r, i) => `<button type="button" class="am-li" data-i="${i}"><span style="font-size:20px">${r.icon || '📍'}</span><span><b>${esc(r.name)}</b><small>${esc([r.label, r.dist != null ? distLabel(r.dist) + ' ' + t('fromHere') : ''].filter(Boolean).join(' · '))}</small></span></button>`).join('') : `<p>${esc(t('noResults'))}</p>`}<div class="am-src">${esc(source)}</div>`, title);
    s.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => placeCard(results[+b.dataset.i])));
    results.slice(0, 40).forEach((r) => pin(r, r.icon || '📍', placeCard));
    if (results.length && S.map) {
      const lib = window.maplibregl, bb = new lib.LngLatBounds(); results.slice(0, 20).forEach((r) => bb.extend([r.lon, r.lat]));
      if (results.length === 1) S.map.flyTo({ center: [results[0].lon, results[0].lat], zoom: 15 }); else S.map.fitBounds(bb, { padding: { top: 140, bottom: 260, left: 40, right: 70 }, maxZoom: 16, duration: 600 });
    }
  }
  async function runQuery(text) {
    text = String(text || '').trim(); if (!text) return;
    await ensureMap();
    const coord = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
    if (coord) return placeCard({ name: text, lat: +coord[1], lon: +coord[2], label: '' });
    sheet(`<p>${esc(t('searching'))}</p>`);
    /* The assistant reads English intents; other languages are translated first (online). Place names are searched
       as typed, so Chinese, Arabic or Kurdish names still match local map data. */
    let english = text;
    if (!/^[\x00-\x7f]*$/.test(text) && !mapOffline()) { try { english = (await translateLines([text], 'en').catch(() => [text]))[0]; } catch {} }
    const intent = C.parseIntent(english);
    if (intent.type === 'nearby') return nearby(intent.category, intent.route ? intent.mode || S.set.mode : null);
    if (intent.type === 'whereami') return whereAmI();
    if (intent.type === 'weather') return weatherAt(center());
    const q = intent.type === 'route' ? (english === text ? intent.place : text.replace(/^.*?(到|إلى|بۆ|to)\s*/i, '') || intent.place) : (english === text ? intent.place || text : text);
    const { results, offline } = await findPlaces(q);
    if (intent.type === 'route' && results[0]) { S.dest = results[0]; return directions(results[0], intent.mode || S.set.mode); }
    if (!results.length && !navigator.onLine) return sheet(`<p>${esc(t('offlineNoArea'))}</p>`);
    listResults(results, `${t('go')}: ${text}`, offline ? t('offlineSearch') : t('liveSearch'));
  }

  /* ---------- Nearby places, read from the map tiles themselves (works offline in downloaded areas) ---------- */
  async function tileBytes(z, x, y) {
    const tpl = S.tileTemplate || (await tileTemplate()); if (!tpl) throw new Error('no tiles');
    const res = await getResource(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y));
    return res.status === 204 ? new ArrayBuffer(0) : res.arrayBuffer();
  }
  async function tileTemplate() {
    try { const r = await getResource('https://tiles.openfreemap.org/planet'); const d = await r.json(); S.tileTemplate = d.tiles[0]; store.set('tile-template', S.tileTemplate); return S.tileTemplate; } catch { return S.tileTemplate; }
  }
  async function nearby(catId, routeMode = null) {
    await ensureMap();
    const cat = C.CATEGORIES.find((c) => c.id === catId); if (!cat) return;
    const origin = S.here || center(), z = 14, cx = C.lon2x(origin.lon, z), cy = C.lat2y(origin.lat, z);
    sheet(`<p>${esc(t('searching'))}</p>`);
    const found = [], layers = cat.layer ? [cat.layer] : ['poi'];
    let fromCache = !navigator.onLine;
    for (let ring = 1; ring <= 2 && found.length < 8; ring++) {
      const jobs = [];
      for (let dx = -ring; dx <= ring; dx++) for (let dy = -ring; dy <= ring; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === ring || ring === 1) jobs.push([cx + dx, cy + dy]);
      if (ring === 1) jobs.push([cx, cy]);
      await Promise.all(jobs.map(async ([x, y]) => {
        try {
          const d = C.decodeTile(await tileBytes(z, x, y), layers), toLL = (ex) => C.tileToLonLat(z, x, y, ex);
          for (const ln of layers) for (const f of d[ln]?.features || []) {
            if (!(cat.layer || C.categoryMatches(cat, f.props))) continue;
            const [px, py] = f.parts[0]?.[0] || []; if (px == null) continue;
            if (px < 0 || py < 0 || px > d[ln].extent || py > d[ln].extent) continue;
            const [lon, lat] = toLL(d[ln].extent)(px, py);
            found.push({ name: C.nameIn(f.props, S.set.mapLang) || cat.label.replace(/s$/, ''), local: f.props.name, label: [f.props.subclass, f.props.name && C.nameIn(f.props, S.set.mapLang) !== f.props.name ? f.props.name : ''].filter(Boolean).join(' · '), lat, lon, icon: cat.icon, dist: C.haversine([origin.lon, origin.lat], [lon, lat]) });
          }
        } catch {}
      }));
    }
    const seen = new Set(), list = found.sort((a, b) => a.dist - b.dist).filter((p) => { const k = p.name + Math.round(p.lat * 2000) + Math.round(p.lon * 2000); return !seen.has(k) && seen.add(k); }).slice(0, 25);
    listResults(list, `${cat.icon} ${t('nearby')}: ${cat.label}`, `${fromCache || S.lastSource === 'offline' ? t('mapDataOffline') : t('mapData')} · ${list.length}`);
    if (cat.id === 'hotel') el('amSheet').insertAdjacentHTML('beforeend', `<div class="am-row"><button type="button" class="am-btn gold" data-go="travel">${esc(t('hotelsHere'))}</button></div>`);
    if (routeMode && list[0]) directions(list[0], routeMode);
  }

  /* ---------- Place card ---------- */
  function placeCard(p) {
    clearMarkers(); pin(p, p.icon || '📍');
    /* With your position known, the map shows you and the place together, and the card says how far it is. */
    const me = S.here, far = me ? C.haversine([me.lon, me.lat], [p.lon, p.lat]) : null;
    if (S.map && me && far > 30 && far < 60000 && window.maplibregl) {
      showHere(me);
      S.map.fitBounds(new window.maplibregl.LngLatBounds().extend([me.lon, me.lat]).extend([p.lon, p.lat]), { padding: { top: 120, bottom: 280, left: 50, right: 80 }, maxZoom: 17, duration: 600 });
    } else S.map?.flyTo({ center: [p.lon, p.lat], zoom: Math.max(S.map.getZoom(), 15), duration: 600 });
    if (far != null) p = { ...p, label: [p.label, `${distLabel(far)} ${t('fromYou')} · ${far < 2500 ? t('walkMin', { n: Math.max(1, Math.round(far * 1.25 / 80)) }) : t('driveMin', { n: Math.max(1, Math.round(far * 1.3 / 500)) })}`].filter(Boolean).join(' · ') };
    const s = sheet(`<h4>${esc(p.icon || '📍')} ${esc(p.name)}</h4><div class="mini">${esc(p.label || '')}</div>
      <div class="am-row"><button type="button" class="am-btn" data-a="dir">🧭 ${esc(t('directions'))}</button><button type="button" class="am-btn light" data-a="wx">🌦️ ${esc(t('weatherHere'))}</button>
      <button type="button" class="am-btn light" data-a="save">⬇️ ${esc(t('saveArea'))}</button><button type="button" class="am-btn light" data-a="share">🔗 ${esc(t('share'))}</button><button type="button" class="am-btn light" data-a="street">👁️ ${esc(t('v_street'))}</button></div>
      <div class="am-src">${esc(p.offline ? t('offlineSearch') : p.source || t('mapData'))} · ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</div>`, p.name);
    s.querySelector('[data-a=dir]').onclick = () => directions(p, S.set.mode);
    s.querySelector('[data-a=wx]').onclick = () => weatherAt(p);
    s.querySelector('[data-a=street]').onclick = () => streetSheet(p);
    s.querySelector('[data-a=save]').onclick = () => { S.map.jumpTo({ center: [p.lon, p.lat], zoom: 12 }); offlineSheet(); };
    s.querySelector('[data-a=share]').onclick = async () => {
      const url = `${location.origin}/?aivaMap=${p.lat.toFixed(5)},${p.lon.toFixed(5)}#maps`;
      try { if (navigator.share) await navigator.share({ title: p.name, url }); else { await navigator.clipboard.writeText(url); s.querySelector('[data-a=share]').textContent = '✓'; } } catch {}
    };
  }
  function weatherAt(p) {
    document.querySelector('[data-go="weather"]')?.click();
    if (window.AivaWeather?.load) window.AivaWeather.load({ name: p.name || 'Map location', lat: +(+p.lat).toFixed(3), lon: +(+p.lon).toFixed(3), cc: p.cc || '', admin: '', country: '' });
  }
  async function whereAmI() {
    const p = (await locate()) || center();
    let name = `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`, label = '';
    if (navigator.onLine) { try { const r = await fetch(`/api/maps/reverse?lat=${p.lat}&lon=${p.lon}&lang=${encodeURIComponent(S.set.uiLang)}`); const d = await r.json(); if (r.ok) { name = d.name || name; label = d.label; } } catch {} }
    placeCard({ name: `${t('whereami')} ${name}`, label, lat: p.lat, lon: p.lon });
  }

  /* ---------- Directions ---------- */
  async function onlineRoute(from, to, mode) {
    const qs = new URLSearchParams({ from: `${from.lat},${from.lon}`, to: `${to.lat},${to.lon}`, mode });
    const r = await fetch('/api/maps/route?' + qs, { signal: AbortSignal.timeout(20000) }); const d = await r.json();
    if (!r.ok) throw Object.assign(new Error(d.error || t('noRoute')), { status: r.status });
    return d.routes.map((x) => ({ ...x, offline: false, source: t('liveRoute') }));
  }
  async function offlineRoute(from, to, mode) {
    const t0 = performance.now();
    const w = Math.min(from.lon, to.lon), e = Math.max(from.lon, to.lon), s = Math.min(from.lat, to.lat), n = Math.max(from.lat, to.lat);
    const m = Math.max(0.01, 0.25 * Math.max(e - w, n - s));
    const tiles = C.tilesFor([w - m, s - m, e + m, n + m], 14, 14);
    if (tiles.length > 900) throw new Error('This trip is too long to route on the device. Connect to the internet for a live route.');
    const decoded = [];
    await Promise.all(tiles.map(async ([z, x, y]) => { try { decoded.push({ z, x, y, layers: C.decodeTile(await tileBytes(z, x, y), ['transportation', 'transportation_name']) }); } catch {} }));
    /* The start and the destination must be in downloaded map data; the route may use any other downloaded roads. */
    const has = (p) => decoded.some((d) => d.x === C.lon2x(p.lon, 14) && d.y === C.lat2y(p.lat, 14));
    if (!has(from) || !has(to)) throw new Error(t('offlineNoArea'));
    const g = C.buildGraph(decoded, mode);
    const a = C.nearestNode(g, [from.lon, from.lat]), b = C.nearestNode(g, [to.lon, to.lat]);
    if (!a || !b) throw new Error(t('noRoute'));
    const r = C.astar(g, a.id, b.id, mode === 'car' ? 110 : mode === 'bike' ? 20 : 6);
    if (!r) throw new Error(t('noRoute'));
    /* Street names from the transportation_name layer: the nearest named road within 25 m of each turn. */
    const named = [];
    for (const d of decoded) { const ln = d.layers.transportation_name; if (!ln) continue; const toLL = C.tileToLonLat(d.z, d.x, d.y, ln.extent); for (const f of ln.features) for (const part of f.parts) named.push({ props: f.props, line: part.map(([px, py]) => toLL(px, py)) }); }
    const names = (p, q) => { const probe = q ? [(p[0] * 2 + q[0]) / 3, (p[1] * 2 + q[1]) / 3] : p; let best = null; for (const nl of named) { const hit = C.nearestOnLine(nl.line, probe); if (hit.dist < 25 && (!best || hit.dist < best.d)) best = { d: hit.dist, n: C.nameIn(nl.props, S.set.mapLang) }; } return best ? best.n : ''; };
    const route = C.pathToRoute(g, r.path, r.seconds, names);
    const ms = Math.round(performance.now() - t0);
    return [{ ...route, profile: mode, offline: true, source: `${t('offlineRoute')} (${(ms / 1000).toFixed(1)} s, ${decoded.length} tiles)`, computeMs: ms }];
  }
  /* Whole-country offline route from a downloaded pack's road graph (any distance, speed limits, turn restrictions,
     lanes); null when no downloaded pack with road data covers both ends. */
  async function packRoute(from, to, mode) {
    if (!PK) return null;
    const r = await PK.route(from, to, mode); if (!r) return null;
    return [{ ...r, source: `${t('offlineGraph')} · ${r.pack} (${(r.stats.ms / 1000).toFixed(1)} s)` }];
  }
  async function getRoutes(from, to, mode) {
    if (!mapOffline()) {
      try { return await onlineRoute(from, to, mode); }
      catch (e) { if (e.status && e.status !== 503 && e.status !== 429) throw e; }
    }
    try { const r = await packRoute(from, to, mode); if (r) return r; } catch (e) { if (e.code !== 'snap') throw e; }
    return offlineRoute(from, to, mode);
  }
  function drawRoutes() {
    if (!S.map || !S.map.getSource('am-route')) return;
    S.map.getSource('am-route').setData({ type: 'FeatureCollection', features: S.routes.map((r, i) => ({ type: 'Feature', properties: { i, sel: i === S.sel, offline: !!r.offline }, geometry: { type: 'LineString', coordinates: r.coords } })) });
  }
  function selectRoute(i) { S.sel = i; S.route = S.routes[i]; drawRoutes(); routeSheet(); }
  /* From and To planner, built for phones: My location or a searched start, a searched destination (results appear as
     you type), Walk / Drive / Cycle, then Find route. Works offline inside downloaded areas and country packs. */
  const PLAN_MODES = [['foot', '🚶'], ['car', '🚗'], ['bike', '🚲']];
  function routePlanner(initialFrom = null, initialTo = null, error = '') {
    const named = (p) => p && { ...p, label: p.name || p.label || t('myLocation') };
    const picked = { from: named(initialFrom), to: named(initialTo) };
    /* A phone usually starts where it is: use the known position unless the customer chose something else. */
    if (!picked.from && S.here) picked.from = { ...S.here, label: t('myLocation') };
    let mode = PLAN_MODES.some(([m]) => m === S.set.mode) ? S.set.mode : 'foot';
    const field = (key) => `<form class="am-endpoint" data-endpoint="${key}">
      <label>${esc(t(key))}<input type="search" name="place" value="${esc(picked[key]?.label || '')}" placeholder="${esc(t(key === 'from' ? 'fromHint' : 'toHint'))}" autocomplete="off" enterkeyhint="search"></label>
      ${key === 'from' ? `<button type="button" class="am-btn light" data-use-gps aria-label="${esc(t('myLocation'))}">📍 ${esc(t('myLocation'))}</button>` : `<button type="submit" class="am-btn light">${esc(t('go'))}</button>`}</form>
      <div class="am-endpoint-results" data-results="${key}" aria-live="polite"></div>`;
    const modeBtns = PLAN_MODES.map(([m, icon]) => `<button type="button" data-route-pick="${m}" aria-pressed="${m === mode}">${icon} ${esc(t(m))}</button>`).join('');
    const result = sheet(`<h4>🧭 ${esc(t('planRoute'))}</h4><div class="am-planner">
      ${field('from')}
      ${field('to')}
      <div class="am-seg am-plan-modes" role="group" aria-label="${esc(t('travelBy'))}">${modeBtns}</div>
      <div class="mini" role="status" data-route-status>${esc(error || (mapOffline() ? t('offlineRoutePlaces') : ''))}</div>
      <button type="button" class="am-btn gold am-find" data-find-route>${esc(t('findRoute'))}</button>
      <button type="button" class="am-link" data-open-offline>⬇️ ${esc(t('offline'))} · ${esc(t('worksOffline'))}</button></div>`, t('planRoute'));
    const status = result.querySelector('[data-route-status]');
    const fieldFrom = result.querySelector('[data-endpoint="from"]');
    const epochs = { from: 0, to: 0 }, timers = {};
    const active = () => status.isConnected && !result.hidden;
    const search = async (key, query, auto = false) => {
      const list = result.querySelector(`[data-results="${key}"]`), input = result.querySelector(`[data-endpoint="${key}"]`).elements.place;
      const epoch = ++epochs[key];
      picked[key] = null;
      list.textContent = t('searching');
      try {
        const { results } = await findPlaces(query);
        if (!active() || epochs[key] !== epoch) return null;
        const choices = results.slice(0, 6);
        list.innerHTML = choices.map((place, index) => `<button type="button" class="am-li" data-choice="${index}"><span><b>${esc(place.name)}</b><small>${esc(place.label || '')}</small></span></button>`).join('');
        if (!choices.length) list.textContent = t('noResults');
        list.querySelectorAll('[data-choice]').forEach((button) => {
          button.onclick = () => {
            picked[key] = named(choices[Number(button.dataset.choice)]);
            input.value = picked[key].label;
            list.textContent = '';
            status.textContent = '';
            if (key === 'from' && !picked.to) result.querySelector('[data-endpoint="to"]').elements.place.focus();
          };
        });
        if (auto && choices[0]) { picked[key] = named(choices[0]); input.value = picked[key].label; list.textContent = ''; }
        return picked[key];
      } catch {
        if (active() && epochs[key] === epoch) list.textContent = t('noResults');
        return null;
      }
    };
    for (const form of result.querySelectorAll('[data-endpoint]')) {
      const key = form.dataset.endpoint, input = form.elements.place;
      input.oninput = () => {
        picked[key] = null; epochs[key]++; status.textContent = '';
        const list = result.querySelector(`[data-results="${key}"]`); list.textContent = '';
        clearTimeout(timers[key]);
        const query = input.value.trim();
        if (query.length >= 2) timers[key] = setTimeout(() => search(key, query), 450);
      };
      input.onfocus = () => { if (key === 'from' && picked.from && !picked.from.name) input.select(); };
      form.onsubmit = (event) => { event.preventDefault(); clearTimeout(timers[key]); const query = input.value.trim(); if (query) search(key, query); };
    }
    result.querySelectorAll('[data-route-pick]').forEach((b) => (b.onclick = () => {
      mode = b.dataset.routePick;
      result.querySelectorAll('[data-route-pick]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    result.querySelector('[data-use-gps]').onclick = async () => {
      const epoch = ++epochs.from;
      clearTimeout(timers.from);
      result.querySelector('[data-results="from"]').textContent = '';
      picked.from = null;
      status.textContent = t('searching');
      const fix = await locate(8000);
      if (!active() || epoch !== epochs.from) return;
      status.textContent = fix ? '' : t('noRouteGps');
      if (!fix) return;
      picked.from = { ...fix, label: t('myLocation') };
      fieldFrom.elements.place.value = picked.from.label;
      if (!picked.to) result.querySelector('[data-endpoint="to"]').elements.place.focus();
    };
    result.querySelector('[data-open-offline]').onclick = () => offlineSheet();
    result.querySelector('[data-find-route]').onclick = async () => {
      /* Typed but not chosen: take the best match, as a phone keyboard's Search key would. */
      for (const key of ['from', 'to']) {
        const text = result.querySelector(`[data-endpoint="${key}"]`).elements.place.value.trim();
        if (!picked[key] && text) { clearTimeout(timers[key]); status.textContent = t('searching'); await search(key, text, true); if (!active()) return; }
      }
      if (!picked.from || !picked.to) { status.textContent = t('chooseStops'); return; }
      status.textContent = t('routing');
      directions(picked.to, mode, picked.from);
    };
    if (!picked.to) setTimeout(() => { if (active()) result.querySelector(`[data-endpoint="${picked.from ? 'to' : 'from'}"]`).elements.place.focus({ preventScroll: true }); }, 50);
  }
  async function directions(to, mode = S.set.mode, origin = null) {
    await ensureMap();
    S.dest = to; S.set.mode = mode; saveSettings();
    const loading = sheet(`<p>${esc(t('routing'))}</p>`).querySelector('p');
    const from = origin || S.here || (await locate(8000));
    const start = from ? { ...from, label: from.label || t('myLocation') } : { ...center(), label: t('mapCentre') };
    if (!loading.isConnected || loading.parentElement.hidden) return;
    S.origin = start;
    try {
      const routes = await getRoutes(start, to, mode);
      if (!loading.isConnected || loading.parentElement.hidden) return;
      S.routes = routes; S.sel = 0; S.route = routes[0];
    } catch (e) {
      if (!loading.isConnected || loading.parentElement.hidden) return;
      S.routes = []; S.route = null; drawRoutes();
      return routePlanner(start, to, e.message);
    }
    clearMarkers(); pin(to, '🏁');
    drawRoutes();
    const lib = window.maplibregl, bb = new lib.LngLatBounds(); S.route.coords.forEach((c) => bb.extend(c));
    S.map.fitBounds(bb, { padding: { top: 150, bottom: 300, left: 40, right: 70 }, duration: 700 });
    routeSheet();
  }
  function routeSheet() {
    const r = S.route, to = S.dest; if (!r) return;
    const modes = PLAN_MODES.map(([m, icon]) => `<button type="button" data-mode="${m}" aria-pressed="${S.set.mode === m}">${icon} ${esc(t(m))}</button>`).join('');
    const opts = S.routes.map((x, i) => `<button type="button" class="am-li" data-r="${i}" aria-pressed="${i === S.sel}"><span>${i === S.sel ? '🔵' : '⚪'}</span><span><b>${C.formatDuration(x.duration)} · ${distLabel(x.distance)}</b><small>${esc(i === 0 ? t('fastest') : t('alt'))}${x.summary ? ' · ' + esc(x.summary) : ''}</small></span></button>`).join('');
    const steps = r.steps.map((st) => `<li>${esc(instructionText(st))}${st.distance ? ` <small>· ${distLabel(st.distance)}</small>` : ''}${st.lanes ? ` <span aria-label="${esc(t('lanes'))}">${C.laneGlyphs(st.lanes).map((l) => (l.valid ? `<b>${l.glyph}</b>` : `<span style="opacity:.4">${l.glyph}</span>`)).join(' ')}</span>` : ''}</li>`).join('');
    const s = sheet(`<h4>🧭 ${esc(to.name)}</h4><div class="mini">${esc(t('from'))}: ${esc(S.origin?.label || '')}</div>
      <div class="am-row"><div class="am-seg" role="group">${modes}</div><button type="button" class="am-btn light" data-edit-route>${esc(t('editRoute'))}</button></div>${opts}
      <div class="am-row"><button type="button" class="am-btn gold" id="amGo">▶ ${esc(t('start'))}</button><button type="button" class="am-btn light" id="amSim">${esc(t('preview'))}</button></div>
      <details><summary>${esc(t('steps'))} (${r.steps.length})</summary><ol style="padding-inline-start:20px;line-height:1.6">${steps}</ol></details><div class="am-src">${esc(r.source)}</div>`, t('directions'));
    s.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => directions(to, b.dataset.mode, S.origin)));
    s.querySelector('[data-edit-route]').onclick = () => routePlanner(S.origin, to);
    if (PK) { s.querySelector('.am-seg')?.insertAdjacentHTML('beforeend', `<button type="button" data-transit>🚌 ${esc(t('transit'))}</button>`); s.querySelector('[data-transit]').onclick = () => transitSheet(to); }
    s.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => selectRoute(+b.dataset.r)));
    el('amGo').onclick = () => startNav(false);
    el('amSim').onclick = () => startNav(true);
  }

  /* ---------- Public transport from downloaded timetables (works offline) ---------- */
  const MODE_ICON = { bus: '🚌', coach: '🚌', trolleybus: '🚎', tram: '🚊', metro: '🚇', train: '🚆', ferry: '⛴️', 'cable car': '🚡', gondola: '🚠', funicular: '🚞', monorail: '🚝' };
  async function transitSheet(to, when = new Date()) {
    const from = S.origin || S.here || center();
    sheet(`<p>${esc(t('routing'))}</p>`);
    let r, d;
    try { [r, d] = await Promise.all([PK.journeys(from, to, when), PK.departures(from, when)]); }
    catch (e) { return sheet(`<h4>🚌 ${esc(t('transit'))}</h4><p>${esc(e.message)}</p>`, t('transit')); }
    if (!r) return sheet(`<h4>🚌 ${esc(t('transit'))}</h4><p>${esc(t('noTimetable'))}</p>`, t('transit'));
    const leg = (l) => (l.type === 'walk' ? `🚶 ${l.minutes} min${l.to.name ? ' → ' + esc(l.to.name) : ''}` : `${MODE_ICON[l.mode] || '🚌'} <b>${esc(l.line)}</b> ${esc(l.headsign || l.name)} · ${esc(l.depText)} ${esc(l.from.name)} → ${esc(l.arrText)} ${esc(l.to.name)} <small>(${l.stops} ${esc(t('stopsWord'))}${l.operator ? ' · ' + esc(l.operator) : ''})</small>`);
    const list = r.journeys.map((j, i) => `<div class="am-li" data-j="${i}" style="display:block"><b>${esc(j.departText)} → ${esc(j.arriveText)} · ${j.minutes} min · ${j.changes ? `${j.changes} ${esc(t(j.changes > 1 ? 'changes' : 'change'))}` : esc(t('direct'))}</b><ol style="padding-inline-start:20px;margin:6px 0;line-height:1.6">${j.legs.map((l) => `<li>${leg(l)}</li>`).join('')}</ol></div>`).join('');
    const deps = (d?.stops || []).filter((x) => x.departures.length).slice(0, 3).map((st) => `<div class="am-li" style="display:block"><b>🚏 ${esc(st.name)}${st.code ? ' (' + esc(st.code) + ')' : ''}</b> <small>${st.metres} m</small><div class="mini">${st.departures.slice(0, 5).map((x) => `${MODE_ICON[x.mode] || '🚌'} ${esc(x.line)} ${esc(x.headsign)} · ${esc(x.depText)}`).join('<br>')}</div></div>`).join('');
    const s = sheet(`<h4>🚌 ${esc(to.name || t('transit'))}</h4><div class="mini">${esc(t('from'))}: ${esc(S.origin?.label || t('myLocation'))} · ${esc(when.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}</div>
      ${list || `<p>${esc(t('noJourney'))}</p>`}${r.walk ? `<p class="mini">🚶 ${esc(t('walkAll'))}: ${r.walk.minutes} min</p>` : ''}
      ${deps ? `<h4 style="margin-top:10px">${esc(t('departuresNear'))}</h4>${deps}` : ''}
      <div class="am-src">${esc(t('timetableNote'))} · ${esc(r.source || '')}${r.licence ? ' · ' + esc(r.licence) : ''}</div>`, t('transit'));
    const draw = (j) => { if (!S.map?.getSource('am-route')) return; S.map.getSource('am-route').setData({ type: 'FeatureCollection', features: j.legs.filter((l) => l.type === 'ride').map((l) => ({ type: 'Feature', properties: { sel: true, offline: true }, geometry: { type: 'LineString', coordinates: l.path } })) }); };
    if (r.journeys[0]) draw(r.journeys[0]);
    s.querySelectorAll('[data-j]').forEach((b) => (b.onclick = () => draw(r.journeys[+b.dataset.j])));
    panel.dataset.lastTransit = JSON.stringify({ journeys: r.journeys.length, first: r.journeys[0] && [r.journeys[0].departText, r.journeys[0].arriveText, r.journeys[0].changes] });
    return r;
  }

  /* ---------- Instructions and voice ---------- */
  function instructionText(st) { return C.instruction(st, S.tpl || C.TEMPLATES); }
  const ARROWS = { left: '⬅', right: '➡', 'slight left': '↖', 'slight right': '↗', 'sharp left': '↙', 'sharp right': '↘', uturn: '↩', straight: '⬆' };
  /* Roundabouts turn clockwise where traffic keeps left (UK, Japan, Australia…) and anticlockwise elsewhere. */
  const sideOf = (st) => st.side || (st.location ? (C.drivesLeftAt(st.location[0], st.location[1]) ? 'left' : 'right') : S.here && C.drivesLeftAt(S.here.lon, S.here.lat) ? 'left' : 'right');
  const arrowFor = (st) => (st.type === 'arrive' ? '🏁' : /roundabout|rotary/.test(st.type) ? C.roundaboutGlyph(sideOf(st)) : ARROWS[st.modifier] || '⬆');
  const VOICE_CODE = { en: 'en-GB', ckb: 'ckb', ar: 'ar', fa: 'fa-IR', tr: 'tr-TR', 'zh-CN': 'zh-CN', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', ru: 'ru-RU', ja: 'ja-JP', hi: 'hi-IN' };
  let audio = null, warnedVoice = false, speechRequest = 0;
  const nativeSpeech = () => window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.TextToSpeech : undefined;
  function voiceIndex(voices, lang, offline) {
    const code = (VOICE_CODE[lang] || lang).toLowerCase(), base = code.split('-')[0];
    const usable = (voice) => !offline || voice.localService;
    const exact = voices.findIndex((voice) => usable(voice) && voice.lang.toLowerCase() === code);
    return exact >= 0 ? exact : voices.findIndex((voice) => usable(voice) && voice.lang.toLowerCase().split('-')[0] === base);
  }
  function stopVoice() {
    speechRequest++;
    audio?.pause();
    window.speechSynthesis?.cancel();
    nativeSpeech()?.stop().catch(() => {});
  }
  async function speak(text) {
    if (!S.set.voice || !text) return;
    const request = ++speechRequest, offline = mapOffline();
    const lang = S.tpl ? S.set.voiceLang : 'en', native = nativeSpeech();
    audio?.pause();
    if (native) {
      try {
        const { voices } = await native.getSupportedVoices();
        if (request !== speechRequest) return;
        const index = voiceIndex(voices, lang, offline);
        if (index >= 0) {
          await native.speak({ text, lang: voices[index].lang, voice: index, category: 'playback' });
          return;
        }
      } catch {
        if (request !== speechRequest) return;
      }
    }
    const voices = window.speechSynthesis?.getVoices?.() || [];
    const voice = voices[voiceIndex(voices, lang, offline)];
    if (voice) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      speechSynthesis.cancel();
      speechSynthesis.speak(utterance);
      return;
    }
    if (!offline) {
      try { audio = new Audio('/api/hub-tts?' + new URLSearchParams({ lang, text })); await audio.play(); return; } catch {}
    }
    if (request === speechRequest && !warnedVoice) { warnedVoice = true; const n = el('amNavNote'); if (n) n.textContent = t('noVoice'); }
  }
  function spokenDistance(m) {
    const u = units(), w = S.tpl || {};
    if (u === 'imperial') { const yd = m / 0.9144; return yd < 300 ? `${Math.max(10, Math.round(yd / 10) * 10)} ${w.yards || 'yards'}` : `${(m / 1609.344).toFixed(1).replace(/\.0$/, '')} ${w.miles || 'miles'}`; }
    return m < 1000 ? `${Math.max(10, Math.round(m / (m < 200 ? 10 : 50)) * (m < 200 ? 10 : 50))} ${w.metres || 'metres'}` : `${(m / 1000).toFixed(1).replace(/\.0$/, '')} ${w.kilometres || 'kilometres'}`;
  }

  /* ---------- Navigation ---------- */
  function stepAlong(route) { const cum = C.cumulative(route.coords); return { cum, at: route.steps.map((s) => (s.location ? C.nearestOnLine(route.coords, s.location, cum).along : 0)) }; }
  async function startNav(simulate) {
    if (!S.route) return;
    el('amSheet').hidden = true;
    S.tpl = await loadDict('tpl', S.set.voiceLang, { ...C.TEMPLATES, metres: 'metres', kilometres: 'kilometres', miles: 'miles', yards: 'yards' });
    const { cum, at } = stepAlong(S.route);
    S.nav = { route: S.route, cum, at, total: cum[cum.length - 1], spoken: new Set(), off: 0, lastReroute: 0, lastIdx: 0, simulate, started: Date.now(), speed: null };
    S.camFollow = true; S.navCam = null; paintCamButtons();
    warnedVoice = false;
    el('amNav').hidden = false; el('amNavBar').hidden = false; el('amNavNote').textContent = simulate ? t('simulated') : '';
    if (!el('amRoot').classList.contains('am-full')) toggleFull(true);
    try { S.wake = await navigator.wakeLock?.request('screen'); } catch {}
    el('amRoot').classList.add('am-navigating');
    S.map.easeTo({ pitch: navPitch(), zoom: is3dView() ? 17.5 : 17, duration: 600 });
    speak(instructionText(S.route.steps[0]));
    /* Inside the native Aiva app (Capacitor), GPS keeps running with the screen off or another app open, through an
       Android foreground service / iOS background location; in a browser the web GPS is used. */
    const BG = window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.BackgroundGeolocation;
    if (simulate) simulateAlong(); else if (BG) {
      panel.dataset.gps = 'native-background'; S.bgFixes = 0;
      S.bgWatch = await BG.addWatcher({ backgroundTitle: 'Aiva Maps', backgroundMessage: t('bgNav'), requestPermissions: true, stale: false, distanceFilter: 3 }, (loc, err) => {
        if (err) { el('amNavNote').textContent = err.code === 'NOT_AUTHORIZED' ? t('noGps') : err.message; return; }
        if (loc) { S.bgFixes++; panel.dataset.bgFixes = String(S.bgFixes); onPosition({ lat: loc.latitude, lon: loc.longitude, acc: loc.accuracy, heading: loc.bearing, speed: loc.speed }); }
      });
    } else if (navigator.geolocation) {
      panel.dataset.gps = 'web';
      S.watch = navigator.geolocation.watchPosition((pos) => onPosition({ lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, heading: pos.coords.heading, speed: pos.coords.speed }),
        () => { el('amNavNote').textContent = t('noGps'); }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    }
    updateBanner(0);
  }
  function simulateAlong() {
    const kmh = { car: 45, bike: 16, foot: 5 }[S.route.profile] || 40, v = kmh / 3.6;
    let s = 0, last = performance.now();
    const tick = (now) => {
      if (!S.nav || !S.nav.simulate) return;
      s += v * Math.min(0.5, (now - last) / 1000) * (S.simFactor || 1); last = now;
      const nav = S.nav, p = C.pointAlong(nav.route.coords, nav.cum, s), q = C.pointAlong(nav.route.coords, nav.cum, s + 5);
      const offset = S.simOffset ? [p[0] + S.simOffset[0], p[1] + S.simOffset[1]] : p;
      onPosition({ lat: offset[1], lon: offset[0], acc: 5, heading: C.bearing(p, q), speed: v });
      if (S.nav && s < nav.total + 5) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  function onPosition(p) {
    const nav = S.nav; if (!nav) return;
    S.here = p; showHere(p);
    const coords = nav.route.coords, here = [p.lon, p.lat];
    const snap = C.nearestOnLine(coords, here, nav.cum, Math.max(0, nav.lastIdx - 3), Math.min(coords.length - 1, nav.lastIdx + 60));
    const snapAll = snap.dist > 30 ? C.nearestOnLine(coords, here, nav.cum) : snap, best = snapAll.dist < snap.dist ? snapAll : snap;
    nav.lastIdx = best.index; nav.speed = p.speed;
    const limit = Math.max(35, Math.min(80, (p.acc || 10) * 1.5));
    if (best.dist > limit) {
      nav.off++;
      if (nav.off >= 3 && Date.now() - nav.lastReroute > 8000) { nav.lastReroute = Date.now(); reroute(p); }
    } else nav.off = 0;
    const along = best.along;
    if (nav.total - along < 20) return arrive();
    updateBanner(along);
    const heading = Number.isFinite(p.heading) && p.speed > 1 ? p.heading : C.bearing(coords[best.index], coords[Math.min(coords.length - 1, best.index + 1)]);
    const zoom = p.speed > 20 ? 15.5 : p.speed > 8 ? 16.3 : 17.2;
    S.navCam = { center: best.dist < limit ? best.point : here, bearing: heading, zoom, pitch: navPitch(), offset: [0, is3dView() ? 140 : 90] };
    /* GPS keeps updating the dot, banner, voice and rerouting, but only moves the camera while follow is on. */
    if (S.camFollow && !S.camGesture) S.map.easeTo({ ...S.navCam, duration: 450 });
  }
  /* ---------- Camera follow / recenter / overview ---------- */
  function paintCamButtons() {
    const rc = el('amRecenter'), ov = el('amOverview'); if (!rc || !ov) return;
    rc.hidden = S.nav ? !!S.camFollow : !(S.meWatch != null && !S.following);
    ov.hidden = !S.nav;
    panel.dataset.camFollow = String(S.nav ? !!S.camFollow : !!S.following);
    if (S.nav) el('amNavNote').textContent = S.camFollow ? (S.nav.simulate ? t('simulated') : '') : t('exploring');
  }
  function pauseFollow() {
    if (S.nav) { if (!S.camFollow) return; S.camFollow = false; }
    else { if (!S.following) return; S.following = false; }
    paintCamButtons();
  }
  function recenter() {
    if (S.nav) {
      S.camFollow = true; paintCamButtons();
      if (S.navCam) S.map.easeTo({ ...S.navCam, duration: 700 });
      else if (S.here) S.map.easeTo({ center: [S.here.lon, S.here.lat], zoom: 17, pitch: navPitch(), duration: 700 });
    } else {
      S.following = true; paintCamButtons();
      if (S.here) S.map.easeTo({ center: [S.here.lon, S.here.lat], zoom: Math.max(S.map.getZoom(), 16), duration: 600 });
      followMe();
    }
  }
  function viewFullRoute() {
    const r = S.nav?.route || S.route; if (!r || !S.map) return;
    S.camFollow = false; if (!S.nav) S.following = false; paintCamButtons();
    const bb = new window.maplibregl.LngLatBounds(); r.coords.forEach((c) => bb.extend(c)); if (S.here) bb.extend([S.here.lon, S.here.lat]);
    const nav = S.nav ? { top: 170, bottom: 170, left: 40, right: 70 } : { top: 150, bottom: 300, left: 40, right: 70 };
    S.map.fitBounds(bb, { padding: nav, bearing: 0, pitch: 0, maxZoom: 17, duration: 800 });
  }
  function updateBanner(along) {
    const nav = S.nav, steps = nav.route.steps;
    let k = nav.at.findIndex((a, i) => i > 0 && a > along + 3); if (k < 0) k = steps.length - 1;
    const st = steps[k], d = Math.max(0, nav.at[k] - along);
    el('amArrow').textContent = arrowFor(st); el('amDist').textContent = distLabel(d); el('amIns').textContent = instructionText(st);
    el('amLanes').innerHTML = st.lanes ? C.laneGlyphs(st.lanes).map((l) => `<span class="${l.valid ? 'on' : ''}">${l.glyph}</span>`).join('') : '';
    const next = steps[k + 1]; el('amThen').textContent = next && nav.at[k + 1] - nav.at[k] < 150 ? C.fill(S.tpl?.then || C.TEMPLATES.then, { instr: instructionText(next) }) : '';
    const remain = nav.total - along, secs = nav.route.duration * (remain / (nav.total || 1));
    el('amEta').textContent = `${t('eta')} ${new Date(Date.now() + secs * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    el('amRemain').textContent = `${C.formatDuration(secs)} · ${distLabel(remain)} ${t('remaining')}`;
    el('amProg').style.width = `${Math.min(100, (along / (nav.total || 1)) * 100).toFixed(1)}%`;
    const sp = nav.speed; el('amSpeed').textContent = Number.isFinite(sp) && sp >= 0 ? String(Math.round(units() === 'imperial' ? sp * 2.23694 : sp * 3.6)) : '–';
    showLimit(nav);
    /* Voice: early, mid and final prompts depending on speed and mode. */
    const fast = (sp || 0) > 16, marks = nav.route.profile === 'car' ? (fast ? [2000, 800, 250] : [500, 180, 40]) : [200, 60, 15];
    for (const m of marks) {
      const key = `${k}:${m}`;
      if (d <= m && d > m * 0.4 && !nav.spoken.has(key)) {
        nav.spoken.add(key); marks.filter((x) => x > m).forEach((x) => nav.spoken.add(`${k}:${x}`));
        const ins = instructionText(st), final = m === marks[marks.length - 1];
        speak(final ? ins : C.fill(S.tpl?.in_dist || C.TEMPLATES.in_dist, { dist: spokenDistance(d), instr: ins.charAt(0).toLowerCase() + ins.slice(1) }));
        break;
      }
    }
  }
  /* Posted speed limit at the current position (offline road graph routes carry them), as a road-sign circle. */
  function showLimit(nav) {
    const lims = nav.route.limits; let sign = el('amLimit');
    if (!sign) { el('amSpeed').insertAdjacentHTML('afterend', `<div id="amLimit" class="am-speed" style="border-color:#d32f2f;margin-left:6px" aria-label="${esc(t('limit'))}" hidden></div>`); sign = el('amLimit'); }
    if (!Array.isArray(lims) || !lims.length) { sign.hidden = true; return; }
    let cur = lims[0]; for (const l of lims) if (l.index <= nav.lastIdx) cur = l;
    if (!cur.kmh) { sign.hidden = true; return; }
    sign.hidden = false; sign.textContent = String(units() === 'imperial' ? Math.round(cur.kmh / 1.609344 / 5) * 5 : cur.kmh);
    const sp = nav.speed; sign.style.background = Number.isFinite(sp) && sp * 3.6 > cur.kmh + 3 ? '#ffe3e3' : '#fff';
  }
  async function reroute(p) {
    const nav = S.nav; if (!nav) return;
    el('amNavNote').textContent = t('rerouting'); panel.dataset.reroutes = String(+(panel.dataset.reroutes || 0) + 1);
    speak(S.tpl?.rerouting || C.TEMPLATES.rerouting);
    try {
      const routes = await getRoutes({ lat: p.lat, lon: p.lon }, S.dest, nav.route.profile);
      if (!S.nav) return;
      S.routes = routes; S.sel = 0; S.route = routes[0]; drawRoutes();
      const { cum, at } = stepAlong(S.route);
      Object.assign(S.nav, { route: S.route, cum, at, total: cum[cum.length - 1], spoken: new Set(), off: 0, lastIdx: 0 });
      el('amNavNote').textContent = S.route.offline ? t('offlineRoute').split('.')[0] : '';
      if (S.nav.simulate) { S.simOffset = null; S.nav.simulate = true; simulateAlong(); }
    } catch (e) { el('amNavNote').textContent = e.message; }
  }
  function arrive() { speak(S.tpl?.arrive || C.TEMPLATES.arrive); el('amIns').textContent = t('arrived'); el('amDist').textContent = ''; el('amArrow').textContent = '🏁'; panel.dataset.arrived = '1'; setTimeout(endNav, 2500); }
  function endNav() {
    if (panel.dataset.arrived !== '1') stopVoice();
    delete panel.dataset.arrived;
    if (S.watch != null) navigator.geolocation.clearWatch(S.watch); S.watch = null;
    if (S.bgWatch != null) { try { window.Capacitor.Plugins.BackgroundGeolocation.removeWatcher({ id: S.bgWatch }); } catch {} S.bgWatch = null; }
    try { S.wake?.release(); } catch {} S.wake = null;
    S.nav = null; S.camFollow = false; S.navCam = null; el('amNav').hidden = true; el('amNavBar').hidden = true; el('amRoot')?.classList.remove('am-navigating'); paintCamButtons();
    S.map?.easeTo({ pitch: viewPitch(), bearing: 0, duration: 500 });
  }

  /* ---------- Offline areas ---------- */
  const GLYPH_RANGES = ['0-255', '256-511', '512-767', '768-1023', '1024-1279', '1280-1535', '1536-1791', '1792-2047', '8192-8447', '8448-8703', '64256-64511', '65024-65279', '65280-65535'];
  const MAX_TILES = 16000;
  const ENGINE_FILES = ['/vendor/maplibre/maplibre-gl.js', '/vendor/maplibre/maplibre-gl.css', '/vendor/maplibre/mapbox-gl-rtl-text.js', '/aiva-maps-core.js', '/aiva-maps-packs.js', '/aiva-maps-router.js', '/aiva-maps-transit.js', '/aiva-maps-app.js', '/'];
  async function offlineSheet() {
    await ensureMap();
    const b = S.map.getBounds(), bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((v) => +v.toFixed(5)), n = C.tileCount(bbox, 0, 14);
    let est = ''; try { const e = await navigator.storage.estimate(); est = t('storage', { used: `${(e.usage / 1048576).toFixed(0)} MB`, quota: `${(e.quota / 1073741824).toFixed(1)} GB` }); } catch {}
    const areas = S.areas.map((a) => `<div class="am-li"><span>🗺️</span><span style="flex:1"><b>${esc(a.name)}</b><small>${(a.bytes / 1048576).toFixed(1)} MB · ${a.tiles} tiles · ${a.places} places · ${new Date(a.created).toLocaleDateString()}${S.tileTemplate && a.version !== S.tileTemplate && navigator.onLine ? ' · ' + esc(t('updateAvailable')) : ''}</small></span>
      ${S.tileTemplate && a.version !== S.tileTemplate && navigator.onLine ? `<button type="button" class="am-btn light" data-up="${a.id}">${esc(t('update'))}</button>` : ''}<button type="button" class="am-btn light" data-del="${a.id}">${esc(t('delete'))}</button></div>`).join('');
    const works = `<details class="am-worksbox"${S.areas.length || (PK && PK.installed().length) ? '' : ' open'}><summary><b>✅ ${esc(t('worksTitle'))}</b></summary><ul class="am-works">${t('worksList').split('|').map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <b>🌐 ${esc(t('needsNet'))}</b><ul class="am-works no">${t('needsList').split('|').map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`;
    const s = sheet(`<h4>⬇️ ${esc(t('offline'))}</h4>${works}<p class="mini">${esc(t('downloadHint'))}</p>
      ${n > MAX_TILES ? `<p>${esc(t('tooBig'))}</p>` : `<p class="mini">${esc(t('estimate', { tiles: n, mb: Math.max(1, Math.round(n * 0.032)) }))}</p><div class="am-row"><button type="button" class="am-btn gold" id="amDl">⬇️ ${esc(t('downloadArea'))}</button></div>`}
      <div id="amDlState" class="mini" aria-live="polite"></div><h4 style="margin-top:12px">${esc(t('areas'))}</h4>${areas || `<p class="mini">${esc(t('none'))}</p>`}<div class="am-src">${esc(est)}</div>`, t('offline'));
    if (PK) { s.insertAdjacentHTML('afterbegin', `<div class="am-row"><button type="button" class="am-btn gold" id="amPacks">🌍 ${esc(t('countries'))}</button></div>`); el('amPacks').onclick = packsSheet; }
    const dl = el('amDl'); if (dl) dl.onclick = () => downloadArea(bbox);
    s.querySelectorAll('[data-del]').forEach((x) => (x.onclick = () => deleteArea(x.dataset.del).then(offlineSheet)));
    s.querySelectorAll('[data-up]').forEach((x) => (x.onclick = () => { const a = S.areas.find((y) => y.id === x.dataset.up); if (a) downloadArea(a.bbox, a); }));
  }
  /* Whole countries and regions: the manager from aiva-maps-packs.js inside the Maps sheet. Labels and icons need the
     map's style, sprite and font files offline too, and Maps needs its engine, so those are saved as soon as the sheet
     opens online. */
  async function packsSheet() {
    const s = sheet('<div id="amPk"></div>', t('countries'));
    PK.onChange(paintBadge);
    if (navigator.onLine) cacheStyleFiles(null).catch(() => {});
    await PK.manager(s.querySelector('#amPk'), { t: (k, v) => (STR[k] ? t(k, v) : '') });
  }
  async function cacheStyleFiles(bbox, signal = AbortSignal.timeout(120000)) {
    const extras = new Set([STYLE_URL.day, STYLE_URL.night, ...ENGINE_FILES.map((f) => new URL(f, location.origin).href)]);
    for (const th of ['day', 'night']) {
      const st = await (await getResource(STYLE_URL[th])).json();
      const sprites = typeof st.sprite === 'string' ? [st.sprite] : (st.sprite || []).map((x) => x.url);
      for (const sp of sprites) for (const sfx of ['.json', '.png', '@2x.json', '@2x.png']) extras.add(sp + sfx);
      const fonts = new Set(); for (const l of st.layers) { const f = l.layout?.['text-font']; if (Array.isArray(f) && typeof f[0] === 'string') fonts.add(f.join(',')); }
      for (const f of fonts) for (const r of GLYPH_RANGES) extras.add(st.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', r));
      for (const src of Object.values(st.sources)) if (src.url && /openfreemap/.test(src.url)) extras.add(src.url);
      if (bbox) for (const src of Object.values(st.sources)) if (src.type === 'raster' && src.tiles) for (const [z, x, y] of C.tilesFor(bbox, 0, Math.min(6, src.maxzoom || 6))) extras.add(src.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y));
    }
    const todo = []; for (const u of extras) if (!(await cacheMatch(u))) todo.push(u);
    await pool(todo, 4, async (u) => { try { await fetchStore(u, signal, 2); } catch {} }, signal);
    return todo.length;
  }
  async function pool(items, limit, fn, signal) { let i = 0; const run = async () => { while (i < items.length && !signal.aborted) { const k = i++; await fn(items[k], k); } }; await Promise.all(Array.from({ length: limit }, run)); }
  async function fetchStore(url, signal, tries = 3) {
    for (let a = 0; a < tries; a++) {
      try { const r = await fetch(url, { signal }); if (r.ok || r.status === 204) { const buf = await r.arrayBuffer(); await cachePut(url, new Response(buf, { status: r.status === 204 ? 200 : r.status, headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' } })); return buf; } }
      catch (e) { if (signal.aborted) throw e; }
      await new Promise((res) => setTimeout(res, 400 * (a + 1)));
    }
    throw new Error('Download failed: ' + url);
  }
  async function downloadArea(bbox, existing = null) {
    if (S.downloading) return;
    const ctl = new AbortController(); S.downloading = ctl;
    const state = el('amDlState'), started = performance.now();
    try {
      try { await navigator.storage?.persist?.(); } catch {}
      const tpl = await tileTemplate(); if (!tpl) throw new Error('Map data is not reachable right now.');
      /* Styles, sprites and fonts for both day and night maps. */
      const extras = new Set(['https://tiles.openfreemap.org/planet', STYLE_URL.day, STYLE_URL.night]);
      /* The map engine and Maps code too, so Maps opens with no connection even if the app was first loaded before
         its offline cache was ready (the app's service worker finds them in this cache). */
      for (const f of ENGINE_FILES) extras.add(new URL(f, location.origin).href);
      for (const th of ['day', 'night']) {
        const st = await (await getResource(STYLE_URL[th])).json();
        const sprites = typeof st.sprite === 'string' ? [st.sprite] : (st.sprite || []).map((s) => s.url);
        for (const sp of sprites) for (const sfx of ['.json', '.png', '@2x.json', '@2x.png']) extras.add(sp + sfx);
        const fonts = new Set(); for (const l of st.layers) { const f = l.layout?.['text-font']; if (Array.isArray(f) && typeof f[0] === 'string') fonts.add(f.join(',')); }
        for (const f of fonts) for (const r of GLYPH_RANGES) extras.add(st.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', r));
        for (const src of Object.values(st.sources)) if (src.type === 'raster' && src.tiles) for (const [z, x, y] of C.tilesFor(bbox, 0, Math.min(6, src.maxzoom || 6))) extras.add(src.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y));
      }
      const tiles = C.tilesFor(bbox, 0, 14), urls = tiles.map(([z, x, y]) => tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y));
      let done = 0, bytes = 0; const total = urls.length + extras.size;
      const tick = () => { if (state) state.innerHTML = `${esc(t('downloading', { done, total }))} <button type="button" class="am-btn light" id="amCancel">${esc(t('cancel'))}</button>`; const c = el('amCancel'); if (c) c.onclick = () => ctl.abort(); };
      tick();
      await pool([...extras], 4, async (u) => { try { bytes += (await fetchStore(u, ctl.signal, 2)).byteLength; } catch {} done++; if (done % 10 === 0) tick(); }, ctl.signal);
      const index = new Map();
      await pool(urls, 8, async (u, k) => {
        const buf = await fetchStore(u, ctl.signal); bytes += buf.byteLength; done++;
        if (tiles[k][0] === 14 && buf.byteLength) indexTile(tiles[k], buf, index);
        if (done % 25 === 0) tick();
      }, ctl.signal);
      if (ctl.signal.aborted) throw new Error('Download cancelled.');
      const id = existing?.id || 'a' + Date.now().toString(36);
      const places = [...index.values()];
      await cachePut(`https://aiva-maps.offline/index/${id}.json`, new Response(JSON.stringify(places), { headers: { 'Content-Type': 'application/json' } }));
      S.indexes.delete(id);
      let name = existing?.name;
      if (!name) { const c = [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]; name = `${c[1].toFixed(3)}, ${c[0].toFixed(3)}`; try { const r = await fetch(`/api/maps/reverse?lat=${c[1]}&lon=${c[0]}&lang=${S.set.uiLang}`); const d = await r.json(); if (r.ok) name = [d.label?.split(',').slice(-3, -1).join(',').trim() || d.name].filter(Boolean)[0] || name; } catch {} }
      const old = existing ? { ...existing } : null;
      const area = { id, name, bbox, tiles: urls.length, bytes, places: places.length, created: Date.now(), version: tpl, seconds: Math.round((performance.now() - started) / 100) / 10 };
      S.areas = [...S.areas.filter((a) => a.id !== id), area]; store.set('areas', S.areas);
      if (old && old.version !== tpl) await deleteTiles(old, true);
      if (state) state.textContent = t('saved', { name, mb: (bytes / 1048576).toFixed(1), n: places.length });
      panel.dataset.lastDownload = JSON.stringify({ tiles: urls.length, bytes, seconds: area.seconds, places: places.length });
      paintBadge();
    } catch (e) { if (state) state.textContent = e.message; }
    finally { S.downloading = null; }
  }
  /* Search index: named places, streets, stations and points of interest from a street-level tile. */
  function indexTile([z, x, y], buf, index) {
    try {
      const d = C.decodeTile(buf, ['poi', 'place', 'transportation_name', 'aerodrome_label', 'water_name', 'park', 'mountain_peak']);
      for (const [ln, layer] of Object.entries(d)) {
        const toLL = C.tileToLonLat(z, x, y, layer.extent);
        for (const f of layer.features) {
          const pr = f.props; if (!pr.name) continue;
          const pts = f.parts[0] || []; const mid = pts[Math.floor(pts.length / 2)]; if (!mid || mid[0] < 0 || mid[1] < 0 || mid[0] > layer.extent || mid[1] > layer.extent) continue;
          const [lon, lat] = toLL(mid[0], mid[1]);
          const key = pr.name + '|' + Math.round(lat * 500) + '|' + Math.round(lon * 500);
          if (index.has(key)) continue;
          const alts = [...new Set(['name:en', 'name:zh-Hans', 'name:zh-Hant', 'name:zh', 'name:ar', 'name:ku', 'name:fa', 'name:tr', 'name:fr', 'name:de', 'name:es', 'name:ru', 'name:ja', 'name:latin'].map((k) => pr[k]).filter((v) => v && v !== pr.name))].join('|');
          index.set(key, { n: pr.name, a: alts, c: ln === 'transportation_name' ? 'street' : pr.subclass || pr.class || ln, x: +lon.toFixed(6), y: +lat.toFixed(6) });
        }
      }
    } catch {}
  }
  async function deleteTiles(area, onlyVersion = false) {
    const keep = new Set();
    for (const a of S.areas) if (a.id !== area.id || onlyVersion) { if (onlyVersion && a.id === area.id) continue; for (const [z, x, y] of C.tilesFor(a.bbox, 0, 14)) keep.add(a.version.replace('{z}', z).replace('{x}', x).replace('{y}', y)); }
    const c = await caches.open(CACHE);
    await Promise.all(C.tilesFor(area.bbox, 0, 14).map(([z, x, y]) => { const u = area.version.replace('{z}', z).replace('{x}', x).replace('{y}', y); return keep.has(u) ? null : c.delete(u); }));
  }
  async function deleteArea(id) {
    const a = S.areas.find((x) => x.id === id); if (!a) return;
    S.areas = S.areas.filter((x) => x.id !== id); store.set('areas', S.areas);
    await deleteTiles(a); try { (await caches.open(CACHE)).delete(`https://aiva-maps.offline/index/${id}.json`); } catch {}
    S.indexes.delete(id); paintBadge();
  }

  /* ---------- Settings ---------- */
  function settingsSheet() {
    const opt = (list, cur) => Object.entries(list).map(([k, v]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const s = sheet(`<h4>⚙️ ${esc(t('settings'))}</h4>
      <label class="am-field">${esc(t('mapLang'))}<select data-k="mapLang">${opt(LABEL_NAMES, S.set.mapLang)}</select></label>
      <label class="am-row"><input type="checkbox" data-k="bilingual"${S.set.bilingual ? ' checked' : ''}> ${esc(t('bilingual'))}</label>
      <label class="am-field">${esc(t('uiLang'))}<select data-k="uiLang">${opt(UI_LANGS, S.set.uiLang)}</select></label>
      <label class="am-field">${esc(t('voiceLang'))}<select data-k="voiceLang">${opt(UI_LANGS, S.set.voiceLang)}</select></label>
      <label class="am-field">${esc(t('themeL'))}<select data-k="theme">${opt({ day: t('light'), night: t('v_dark'), auto: t('autoDayNight') }, S.set.theme)}</select></label>
      <label class="am-field">${esc(t('unitsL'))}<select data-k="units">${opt({ auto: t('auto'), metric: t('metric'), imperial: t('imperial') }, S.set.units)}</select></label>
      <label class="am-row"><input type="checkbox" data-k="buildings"${S.set.buildings ? ' checked' : ''}> ${esc(t('buildingsL'))}</label>
      <label class="am-row"><input type="checkbox" data-k="terrain"${S.set.terrain ? ' checked' : ''}> ${esc(t('terrainL'))}</label>
      <label class="am-row"><input type="checkbox" data-k="voice"${S.set.voice ? ' checked' : ''}> ${esc(t('voiceL'))}</label>
      <div class="am-src">${esc(t('sources'))}: © OpenStreetMap contributors (ODbL) · OpenFreeMap · OpenMapTiles · Photon (komoot) · Nominatim · FOSSGIS OSRM · Terrain Tiles (AWS Open Data) · MapLibre GL JS · NASA GIBS (Blue Marble, Black Marble)${S.cfg?.imagery ? ' · ' + esc(S.cfg.imagery.attribution) : ''}${S.cfg?.streetLevel ? ' · Mapillary (CC BY-SA)' : ''}</div>`, t('settings'));
    s.querySelectorAll('[data-k]').forEach((inp) => (inp.onchange = async () => {
      const k = inp.dataset.k, v = inp.type === 'checkbox' ? inp.checked : inp.value; S.set[k] = v; saveSettings();
      if (k === 'uiLang') { S.ui = await loadDict('ui', v, STR); render(); await mountMap(); settingsSheet(); return; }
      if (k === 'voiceLang') { S.tpl = await loadDict('tpl', v, { ...C.TEMPLATES, metres: 'metres', kilometres: 'kilometres', miles: 'miles', yards: 'yards' }); return; }
      if (k === 'buildings') { S.map.setLayoutProperty('am-3d', 'visibility', v ? 'visible' : 'none'); return; }
      if (k === 'terrain') { S.map.setLayoutProperty('am-hillshade', 'visibility', v ? 'visible' : 'none'); applyTerrain(); return; }
      if (k === 'theme' && S.set.view === 'dark' && v !== 'night') { S.set.view = 'standard'; saveSettings(); }
      if (k === 'mapLang' || k === 'bilingual' || k === 'theme') { const th = currentTheme(); S.styleTheme = null; await setTheme(th, true); }
    }));
  }

  /* ---------- My location (GPS needs no internet) ---------- */
  function locateErr(timeout = 15000) {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve({ err: 'unavailable' });
      navigator.geolocation.getCurrentPosition((pos) => { S.here = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy }; showHere(S.here); resolve({ p: S.here }); },
        (e) => resolve({ err: e && e.code === 1 ? 'denied' : 'timeout' }), { enableHighAccuracy: true, timeout, maximumAge: 10000 });
    });
  }
  /* Keeps the blue dot moving with you while Maps is open (stops while navigating, which has its own GPS watch). */
  function followMe() {
    if (!navigator.geolocation) return;
    S.following = true; paintCamButtons();
    if (S.meWatch != null) return;
    S.meWatch = navigator.geolocation.watchPosition((pos) => {
      if (S.nav) return;
      S.here = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy }; showHere(S.here);
      if (S.following && !S.camGesture && S.map) S.map.easeTo({ center: [S.here.lon, S.here.lat], duration: 400 });
    }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
  }
  async function myLocation() {
    const b = el('amMe'); b.setAttribute('aria-busy', 'true'); b.textContent = `📍 ${t('finding')}`;
    await ensureMap();
    const { p, err } = await locateErr();
    b.removeAttribute('aria-busy'); b.textContent = `📍 ${t('meBtn')}`;
    if (!p) return sheet(`<h4>📍 ${esc(t('meBtn'))}</h4><p>${esc(err === 'denied' ? t('gpsDenied') : t('noGps'))}</p>`, t('meBtn'));
    S.map.flyTo({ center: [p.lon, p.lat], zoom: Math.max(S.map.getZoom(), 16), duration: 700 });
    followMe();
    const off = mapOffline(), covered = areaCovering({ lng: p.lon, lat: p.lat });
    let name = '', label = '';
    if (!off) { try { const r = await fetch(`/api/maps/reverse?lat=${p.lat}&lon=${p.lon}&lang=${encodeURIComponent(S.set.uiLang)}`, { signal: AbortSignal.timeout(6000) }); const d = await r.json(); if (r.ok) { name = d.name || ''; label = d.label || ''; } } catch {} }
    const acc = Number.isFinite(p.acc) && p.acc >= 1 ? t('accuracy', { m: distLabel(p.acc) }) : '';
    const note = off ? (covered ? t('gpsOfflineOk') : t('gpsOffline')) : '';
    const s = sheet(`<h4>🔵 ${esc(t('youAreHere'))}</h4>${name ? `<div><b>${esc(name)}</b></div>` : ''}<div class="mini">${esc([label, acc].filter(Boolean).join(' · '))}</div>
      ${note ? `<div class="am-note" role="status">${esc(note)}</div>` : ''}
      <div class="am-row"><button type="button" class="am-btn light" data-a="share">🔗 ${esc(t('share'))}</button><button type="button" class="am-btn light" data-a="nearhotel">🏨 ${esc(C.CATEGORIES.find((c) => c.id === 'hotel').label)}</button>${off && !covered ? `<button type="button" class="am-btn gold" data-a="dl">⬇️ ${esc(t('offline'))}</button>` : ''}</div>
      <div class="am-src">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} · ${esc(t('following'))}</div>`, t('youAreHere'));
    s.querySelector('[data-a=nearhotel]').onclick = () => nearby('hotel');
    s.querySelector('[data-a=dl]')?.addEventListener('click', () => offlineSheet());
    s.querySelector('[data-a=share]').onclick = async () => { const url = `${location.origin}/?aivaMap=${p.lat.toFixed(5)},${p.lon.toFixed(5)}#maps`; try { if (navigator.share) await navigator.share({ title: t('youAreHere'), url }); else await navigator.clipboard.writeText(url); } catch {} };
  }

  /* ---------- Map style selector ---------- */
  const VIEW_ICON = { standard: '🗺️', photo3d: '🏙️', satellite: '🛰️', hybrid: '🛰️', earth: '🌍', globe: '🌐', city3d: '🏢', street: '👁️', terrain: '⛰️', night: '🌃', bright: '🎨', minimal: '⬜', dark: '🌙' };
  function viewAvailability(v) {
    if (v === 'satellite' || v === 'hybrid') return S.cfg?.imagery ? [true, `${S.cfg.imagery.name} · ${t('needsNet')}`] : [false, t('needsImagery').split('.')[0]];
    if (v === 'street') return [true, S.cfg?.streetLevel ? `Mapillary · ${t('needsNet')}` : t('needsNet')];
    if (v === 'terrain') return [true, t('needsNet')];
    if (v === 'earth' || v === 'globe' || v === 'night') return [true, t('freeNasa')];
    return [true, t('offlineOk')];
  }
  const viewPitch = (v = viewState().view) => (is3dView(v) ? 62 : v === 'terrain' ? 50 : 0);
  const navPitch = () => (is3dView() ? 65 : S.set.buildings ? 55 : 0);
  function styleSheet() {
    const cards = VIEWS.map((v) => { const [ok, tag] = viewAvailability(v); return `<button type="button" class="am-view" data-view="${v}" aria-pressed="${v === S.set.view}"><b>${VIEW_ICON[v]} ${esc(t('v_' + v))}</b><small>${esc(t('vd_' + v))}</small><span class="tag${ok ? '' : ' no'}">${esc(tag)}</span></button>`; }).join('');
    const note = viewState().note;
    const s = sheet(`<h4>🗺️ ${esc(t('mapStyle'))}</h4>${note ? `<div class="am-note" role="status">${esc(note)}</div>` : ''}<div class="am-views">${cards}</div>${S.set.view === 'photo3d' ? `<div class="am-src">${esc(t('photoNote'))}</div>` : ''}`, t('mapStyle'));
    s.querySelectorAll('[data-view]').forEach((b) => (b.onclick = async () => { await setView(b.dataset.view); styleSheet(); }));
  }
  async function setView(v) {
    if (!VIEWS.includes(v)) return;
    S.set.view = v;
    if (v === 'dark') S.set.theme = 'night'; else if (S.set.theme === 'night' && v !== 'night') S.set.theme = 'day';
    saveSettings();
    await ensureMap(); await loadConfig();
    await setTheme(currentTheme(), true);
    const z = S.map.getZoom(), wide = { globe: 1.8, earth: 4, night: 4 }[v];
    S.map.easeTo({ pitch: S.nav ? navPitch() : viewPitch(), bearing: is3dView() && !S.map.getBearing() ? -20 : S.map.getBearing(), zoom: is3dView() && z < 15.5 ? 16.2 : wide && z > wide + 2 ? wide : z, duration: 900 });
    el('am3d')?.setAttribute('aria-pressed', String(is3dView()));
    if (v === 'street') sheet(`<p>👁️ ${esc(t('tapForStreet'))}</p>`, t('v_street'));
  }
  /* Street-level photos open in the provider's own viewer (Mapillary: free, CC BY-SA; Google Street View: a free
     Maps URL with no API key), so no imagery is copied into Aiva. */
  function streetSheet(p) {
    const lat = (+p.lat).toFixed(6), lon = (+p.lon).toFixed(6);
    const mly = `https://www.mapillary.com/app/?lat=${lat}&lng=${lon}&z=17`;
    const gsv = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}`;
    sheet(`<h4>👁️ ${esc(t('streetHere'))}</h4><div class="mini">${lat}, ${lon}</div>
      <div class="am-row"><a class="am-btn" href="${mly}" target="_blank" rel="noopener">${esc(t('openMapillary'))} ↗</a><a class="am-btn light" href="${gsv}" target="_blank" rel="noopener">${esc(t('openStreetView'))} ↗</a></div>
      <div class="am-src">${esc(t('streetNote'))}</div>`, t('streetHere'));
  }

  /* ---------- From and To on the main screen ---------- */
  function bindRouteBar() {
    const picked = { from: null, to: null }, timers = {}, epochs = { from: 0, to: 0 };
    const input = { from: el('amFrom'), to: el('amQ') }, sugg = el('amSugg');
    let active = null;
    /* Hiding also cancels a pending suggestion, so a list never reappears after Search was pressed. */
    const hide = () => { for (const k of ['from', 'to']) { clearTimeout(timers[k]); epochs[k]++; } sugg.hidden = true; sugg.innerHTML = ''; active = null; };
    const show = (key, html) => { active = key; sugg.hidden = false; sugg.innerHTML = html; };
    async function suggest(key, query) {
      const epoch = ++epochs[key];
      show(key, `<div class="am-li"><small>${esc(t('searching'))}</small></div>`);
      let res = { results: [], offline: false };
      try { res = await findPlaces(query); } catch {}
      if (epochs[key] !== epoch || active !== key) return;
      const list = res.results.slice(0, 6);
      if (!list.length) return show(key, `<div class="am-li"><small>${esc(t('noResults'))}</small></div>`);
      show(key, list.map((r, i) => `<button type="button" class="am-li" data-sg="${i}"><span>${esc(r.icon || '📍')}</span><span><b>${esc(r.name)}</b><small>${esc(r.label || '')}</small></span></button>`).join('') + `<div class="am-src">${esc(res.offline ? t('offlineSearch') : t('liveSearch'))}</div>`);
      sugg.querySelectorAll('[data-sg]').forEach((b) => (b.onclick = () => {
        picked[key] = list[+b.dataset.sg]; input[key].value = picked[key].name; hide();
        if (key === 'from') input.to.focus(); else el('amFind').focus();
      }));
    }
    for (const key of ['from', 'to']) {
      input[key].addEventListener('input', () => {
        picked[key] = null; clearTimeout(timers[key]);
        const q = input[key].value.trim();
        if (q.length < 2) return hide();
        timers[key] = setTimeout(() => suggest(key, q), 400);
      });
      input[key].addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
    }
    input.from.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.to.focus(); } });
    /* Enter in To keeps the assistant: "nearest pharmacy", "take me to Canton Tower on foot", or a place search. */
    el('amForm').onsubmit = (e) => { e.preventDefault(); hide(); runQuery(input.to.value); };
    el('amFromGps').onclick = () => { picked.from = null; input.from.value = ''; input.from.placeholder = t('fromPh'); hide(); };
    el('amSwap').onclick = () => {
      [picked.from, picked.to] = [picked.to, picked.from];
      const a = input.from.value, b = input.to.value; input.from.value = b; input.to.value = a; hide();
    };
    el('amModes').onclick = (e) => {
      const b = e.target.closest('[data-top-mode]'); if (!b) return;
      S.topMode = b.dataset.topMode; if (S.topMode !== 'transit') { S.set.mode = S.topMode; saveSettings(); }
      el('amModes').querySelectorAll('[data-top-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
    const resolve = async (key) => {
      if (picked[key]) return picked[key];
      const q = input[key].value.trim(); if (!q) return null;
      const { results } = await findPlaces(q).catch(() => ({ results: [] }));
      if (results[0]) { picked[key] = results[0]; input[key].value = results[0].name; }
      return picked[key];
    };
    el('amFind').onclick = async () => {
      hide();
      const toText = input.to.value.trim();
      if (!toText) { input.to.focus(); return sheet(`<p>${esc(t('chooseStops'))}</p>`); }
      sheet(`<p>${esc(t('searching'))}</p>`);
      const [from, to] = [await resolve('from'), await resolve('to')];
      if (input.from.value.trim() && !from) return sheet(`<p>${esc(t('noResults'))}: ${esc(input.from.value)}</p>`);
      if (!to) return sheet(`<p>${esc(mapOffline() ? t('offlineNoArea') : t('noResults'))}: ${esc(toText)}</p>`);
      if (topMode() === 'transit') { S.origin = from || null; S.dest = to; return PK ? transitSheet(to) : sheet(`<p>${esc(t('noTimetable'))}</p>`); }
      directions(to, topMode(), from ? { ...from, label: from.name } : null);
    };
    document.addEventListener('click', (e) => { if (active && !e.target.closest('#amRoute')) hide(); });
  }

  /* ---------- Wiring ---------- */
  function toggleFull(on) {
    const r = el('amRoot'), want = on ?? !r.classList.contains('am-full');
    r.classList.toggle('am-full', want); el('amFull').setAttribute('aria-pressed', String(want)); setTimeout(() => S.map?.resize(), 50);
  }
  function bindUI() {
    bindRouteBar();
    el('amStyle').onclick = styleSheet;
    el('amPlan').onclick = () => routePlanner();
    el('amOffChip').onclick = () => offlineSheet();
    el('amChips').onclick = (e) => { const b = e.target.closest('[data-cat]'); if (b) nearby(b.dataset.cat); };
    el('amLocate').onclick = () => myLocation();
    el('amMe').onclick = () => myLocation();
    el('am3d').setAttribute('aria-pressed', String(is3dView()));
    el('am3d').onclick = () => { const on = S.map.getPitch() < 20; S.map.easeTo({ pitch: on ? 60 : 0, bearing: on ? S.map.getBearing() || -20 : 0, zoom: on ? Math.max(S.map.getZoom(), 16) : S.map.getZoom(), duration: 700 }); el('am3d').setAttribute('aria-pressed', String(on)); };
    el('amOff').onclick = offlineSheet; el('amSet').onclick = settingsSheet; el('amFull').onclick = () => toggleFull();
    el('amEnd').onclick = endNav;
    el('amRecenter').onclick = recenter; el('amOverview').onclick = viewFullRoute;
    el('amMute').onclick = () => { S.set.voice = !S.set.voice; saveSettings(); el('amMute').textContent = S.set.voice ? '🔊' : '🔇'; el('amMute').setAttribute('aria-label', S.set.voice ? t('mute') : t('unmute')); if (!S.set.voice) stopVoice(); };
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition, mic = el('amMic');
    if (!Rec) mic.hidden = true;
    else mic.onclick = () => { const r = new Rec(); r.lang = VOICE_CODE[S.set.uiLang] || 'en-GB'; r.interimResults = false; r.onresult = (e) => { const q = e.results[0][0].transcript; el('amQ').value = q; runQuery(q); }; mic.textContent = '⏺'; r.onend = () => { mic.textContent = '🎤'; }; try { r.start(); } catch {} };
    if (!el('amQ').title) el('amQ').title = t('assistantHint');
  }
  async function mountMap() {
    if (S.map) { const old = S.map; S.map = null; S.hereMarker = null; S.markers = []; try { old.remove(); } catch {} }
    try { await ensureMap(); paintBadge(); } catch (e) { const m = /webgl/i.test(String(e?.message || e)) && !/switched off/.test(String(e?.message)) ? 'This browser cannot draw maps because 3D graphics (WebGL) is unavailable. Open Aiva in Chrome or Safari, or turn on hardware acceleration.' : e.message; el('amMap').innerHTML = `<div style="padding:24px;padding-top:calc(var(--am-top,200px) + 90px);max-width:520px;line-height:1.5">${esc(m)}</div>`; }
  }
  const onNet = async () => { paintBadge(); if (navigator.onLine) await loadConfig(); if (S.map && viewState().view !== S.styleView) await setTheme(currentTheme(), true); applyTerrain(); };
  window.addEventListener('online', onNet);
  window.addEventListener('offline', onNet);

  /* Draws the Maps screen once; every caller waits for the same drawing. The map itself keeps loading in the background,
     so the planner and the offline sheet open straight away even on a slow connection. */
  let opening = null;
  function open() {
    if (!opening) opening = (async () => { S.ui = await loadDict('ui', S.set.uiLang, STR); render(); S.mounting = mountMap(); })();
    else setTimeout(() => S.map?.resize(), 60);
    return opening;
  }
  const obs = new MutationObserver(() => { if (panel.classList.contains('active')) open(); });
  obs.observe(panel, { attributes: true, attributeFilter: ['class'] });
  if (panel.classList.contains('active')) open();
  /* For other Aiva sections: open Maps at a place, or with directions to it. */
  /* Home dashboard shortcut: one tap to the route planner or to offline downloads. */
  function homeCard() {
    const home = document.getElementById('home'); if (!home || document.getElementById('amHome')) return;
    const card = document.createElement('div'); card.id = 'amHome'; card.className = 'card';
    card.style.cssText = 'display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:14px 0';
    card.innerHTML = `<span style="font-size:34px" aria-hidden="true">🗺️</span><div style="flex:1;min-width:180px"><b>${esc(STR.homeTitle)}</b><p class="helper" style="margin:2px 0 0">${esc(STR.homeSub)}</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn gold" data-am-home="plan">🧭 ${esc(STR.planRoute)}</button><button type="button" class="btn light" data-am-home="offline">⬇️ ${esc(STR.offline)}</button></div>`;
    const anchor = home.querySelector('.section-head'); home.insertBefore(card, anchor || null);
    card.querySelectorAll('[data-am-home]').forEach((b) => (b.onclick = () => (b.dataset.amHome === 'plan' ? window.AivaMaps.plan() : window.AivaMaps.offline())));
  }
  homeCard();
  async function openMaps() { document.querySelector('[data-go="maps"]')?.click(); if (location.hash !== '#maps') try { history.replaceState(null, '', '#maps'); } catch {} await open(); }
  window.AivaMaps = {
    async plan(from = null, to = null) { await openMaps(); routePlanner(from, to); },
    async offline() { await openMaps(); return offlineSheet(); },
    async show(p) { document.querySelector('[data-go="maps"]')?.click(); await open(); await ensureMap(); placeCard(p); },
    async directions(p, mode) { document.querySelector('[data-go="maps"]')?.click(); await open(); return directions(p, mode); },
    /* Test and support hooks (no effect on normal use). */
    _state: S, _simulate(factor = 1, offset = null) { S.simFactor = factor; S.simOffset = offset; }, _offlineRoute: offlineRoute, _download: downloadArea, _offlineSearch: offlineSearch, _packsSheet: packsSheet, _cacheStyleFiles: cacheStyleFiles, _getRoutes: getRoutes, _startNav: startNav, _endNav: endNav, _transitSheet: transitSheet
  };
})();
