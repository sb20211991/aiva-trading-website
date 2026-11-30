/* Aiva Weather: live weather, forecasts, alerts and maps inside Aiva (app.aivatrading.uk and aivatrading.uk).
   Every number shown comes from /api/weather (provider replies, or labelled calculations on them). Forecast-model
   "current" values are labelled as model values, not a station observation; observed values come from named
   reporting stations with their distance and report time. Nothing is generated in the browser.
   Mounts itself wherever it finds: #weather (full section), #home (dashboard card), #asForm (Aiva Search card). */
(() => {
  'use strict';
  const API = (window.AIVA_WEATHER_API || '/api/weather').replace(/\/$/, '');
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const REFRESH_MS = 10 * 60e3;

  /* ---------- Language ---------- */
  const T = {
    en: { title: 'Aiva Weather', tagline: 'Live weather, forecasts, alerts and maps for anywhere in the world', search: 'Search any city, town or place…', myLoc: 'My location',
      locating: 'Finding your location…', locDenied: 'Location permission was not given. Search for a place instead.', locNone: 'Location is not available on this device.',
      now: 'Now', feels: 'Feels like', feelsCalc: 'calculated from temperature, humidity and wind', humidity: 'Humidity', pressure: 'Pressure', wind: 'Wind', gusts: 'Gusts',
      visibility: 'Visibility', uv: 'UV index', uvClear: 'clear-sky UV', cloud: 'Cloud cover', precip: 'Precipitation', rainChance: 'Chance of rain', sunrise: 'Sunrise', sunset: 'Sunset',
      sunCalc: 'calculated', polarDay: 'Sun up all day', polarNight: 'Sun down all day', notProvided: 'not provided by this source',
      model: 'Forecast-model value for this hour — not a station observation', observed: 'Observed', observedAt: 'Observed at {s}, {d} away, {t}',
      noStation: 'No reporting weather station within 60 km in the last 3 hours.', hourly: 'Next 48 hours', daily: '{n}-day forecast', today: 'Today',
      air: 'Air quality', airNone: 'Air-quality data is not connected yet. It will appear here once Aiva’s licensed air-quality source is switched on.',
      alerts: 'Weather warnings', noAlerts: 'No active warnings from {s} for this area.', alertsFailed: 'Could not reach {s} just now. Check the official service before travelling.',
      alertsUnsure: '{n} warning(s) from {s} are in force elsewhere in the country, and the official area does not say whether it includes this place. Open them below to check the area.',
      alertsOther: 'Other warnings from {s}',
      alertsGlobal: 'Official national warnings for this country are not connected yet — check the local meteorological service. Global hazards (GDACS) were checked: none nearby.',
      until: 'until', from: 'from', official: 'Official details', saved: 'Saved places', save: 'Save place', saveDone: 'Saved', remove: 'Remove', compare: 'Compare saved places',
      compareEmpty: 'Save places with ☆ to compare their weather side by side.', place: 'Place', hiLo: 'High / low', map: 'World weather map', updated: 'Updated {t}',
      provider: 'Forecast by {p}', modelRun: 'model run {t}', refresh: 'Refresh', autoRefresh: 'Updates automatically every 10 minutes', stale: 'Could not refresh at {t}. Showing data from {u}.',
      error: 'Weather data is not available right now. Please try again shortly.', loading: 'Loading weather…', noResults: 'No places found. Try another spelling.',
      units: 'Units', theme: 'Theme', auto: 'Auto', light: 'Light', dark: 'Dark', language: 'Language', open: 'Open Aiva Weather', destination: 'Weather at your destination',
      tripDay: 'your travel date', beyond: 'Your travel date is beyond the forecast range ({n} days). Check again closer to departure.', tapMap: 'Tap the map to see the forecast there',
      zoomIn: 'Zoom in to see station reports', layers: 'Layers', storms: 'Storms', stations: 'Station reports', modelMaps: 'Forecast maps', modelNeedsKey: 'Forecast maps for temperature, rain, snow, cloud and wind need Aiva’s licensed forecast source, which is not switched on yet.',
      hour: 'Forecast hour', sources: 'Sources', dashboardHint: 'See the weather where you are', show: 'Show local weather', timeEst: 'Local times are estimated for this place.',
      partial: 'partial day', restOfDay: 'rest of today', of: 'of', km: 'km', dir: { N: 'N', NE: 'NE', E: 'E', SE: 'SE', S: 'S', SW: 'SW', W: 'W', NW: 'NW' } },
    ar: { title: 'أيفا للطقس', tagline: 'الطقس المباشر والتوقعات والتحذيرات والخرائط لأي مكان في العالم', search: 'ابحث عن أي مدينة أو بلدة أو مكان…', myLoc: 'موقعي',
      locating: 'جارٍ تحديد موقعك…', now: 'الآن', feels: 'الإحساس', humidity: 'الرطوبة', pressure: 'الضغط', wind: 'الرياح', gusts: 'الهبات', visibility: 'الرؤية', uv: 'مؤشر الأشعة فوق البنفسجية',
      cloud: 'الغيوم', precip: 'الهطول', rainChance: 'احتمال المطر', sunrise: 'الشروق', sunset: 'الغروب', hourly: 'الساعات الـ48 القادمة', daily: 'توقعات {n} أيام', today: 'اليوم',
      air: 'جودة الهواء', alerts: 'تحذيرات الطقس', saved: 'الأماكن المحفوظة', save: 'حفظ المكان', saveDone: 'محفوظ', remove: 'إزالة', compare: 'مقارنة الأماكن المحفوظة',
      place: 'المكان', hiLo: 'العظمى / الصغرى', map: 'خريطة الطقس العالمية', updated: 'آخر تحديث {t}', refresh: 'تحديث', loading: 'جارٍ تحميل الطقس…', units: 'الوحدات',
      theme: 'المظهر', auto: 'تلقائي', light: 'فاتح', dark: 'داكن', language: 'اللغة', open: 'فتح أيفا للطقس', destination: 'الطقس في وجهتك', layers: 'الطبقات', storms: 'العواصف',
      observed: 'مرصود', show: 'عرض الطقس المحلي', sources: 'المصادر', error: 'بيانات الطقس غير متاحة الآن. حاول مرة أخرى بعد قليل.', noResults: 'لم يتم العثور على أماكن.' },
    ckb: { title: 'کەشوهەوای ئایڤا', tagline: 'کەشوهەوای ڕاستەوخۆ، پێشبینی، ئاگادارکردنەوە و نەخشە بۆ هەر شوێنێکی جیهان', search: 'بگەڕێ بۆ هەر شار، شارۆچکە یان شوێنێک…',
      myLoc: 'شوێنەکەم', now: 'ئێستا', feels: 'هەستپێکراو', humidity: 'شێ', pressure: 'پەستان', wind: 'با', gusts: 'زریان', visibility: 'بینین', cloud: 'هەور', precip: 'باران و بەفر',
      rainChance: 'ئەگەری باران', sunrise: 'خۆرهەڵاتن', sunset: 'خۆرئاوابوون', hourly: '٤٨ کاتژمێری داهاتوو', daily: 'پێشبینی {n} ڕۆژ', today: 'ئەمڕۆ', air: 'کوالیتی هەوا',
      alerts: 'ئاگادارکردنەوەی کەشوهەوا', saved: 'شوێنە پاشەکەوتکراوەکان', save: 'پاشەکەوتکردن', saveDone: 'پاشەکەوتکرا', remove: 'لابردن', compare: 'بەراوردکردنی شوێنەکان',
      place: 'شوێن', map: 'نەخشەی کەشوهەوای جیهان', updated: 'نوێکرایەوە {t}', refresh: 'نوێکردنەوە', loading: 'کەشوهەوا بار دەکرێت…', units: 'یەکەکان', theme: 'ڕووکار',
      auto: 'خۆکار', light: 'ڕووناک', dark: 'تاریک', language: 'زمان', open: 'کردنەوەی کەشوهەوای ئایڤا', destination: 'کەشوهەوای شوێنی گەشتەکەت', layers: 'چینەکان', storms: 'گەردەلوول',
      show: 'پیشاندانی کەشوهەوای ناوخۆیی', sources: 'سەرچاوەکان' },
    tr: { title: 'Aiva Hava Durumu', tagline: 'Dünyanın her yeri için canlı hava durumu, tahminler, uyarılar ve haritalar', search: 'Şehir, kasaba veya yer arayın…', myLoc: 'Konumum',
      now: 'Şimdi', feels: 'Hissedilen', humidity: 'Nem', pressure: 'Basınç', wind: 'Rüzgâr', gusts: 'Hamleler', visibility: 'Görüş', uv: 'UV indeksi', cloud: 'Bulutluluk', precip: 'Yağış',
      rainChance: 'Yağış olasılığı', sunrise: 'Gün doğumu', sunset: 'Gün batımı', hourly: 'Sonraki 48 saat', daily: '{n} günlük tahmin', today: 'Bugün', air: 'Hava kalitesi', alerts: 'Hava uyarıları',
      saved: 'Kayıtlı yerler', save: 'Yeri kaydet', saveDone: 'Kaydedildi', remove: 'Kaldır', compare: 'Kayıtlı yerleri karşılaştır', place: 'Yer', hiLo: 'En yüksek / en düşük',
      map: 'Dünya hava haritası', updated: 'Güncellendi {t}', refresh: 'Yenile', loading: 'Hava durumu yükleniyor…', units: 'Birimler', theme: 'Tema', auto: 'Otomatik', light: 'Açık',
      dark: 'Koyu', language: 'Dil', open: 'Aiva Hava Durumu’nu aç', destination: 'Varış noktanızdaki hava', layers: 'Katmanlar', storms: 'Fırtınalar', show: 'Yerel hava durumunu göster', sources: 'Kaynaklar' },
    zh: { title: 'Aiva 天气', tagline: '全球任意地点的实时天气、预报、预警和地图', search: '搜索城市、城镇或地点…', myLoc: '我的位置', now: '现在', feels: '体感', humidity: '湿度', pressure: '气压',
      wind: '风', gusts: '阵风', visibility: '能见度', uv: '紫外线指数', cloud: '云量', precip: '降水', rainChance: '降水概率', sunrise: '日出', sunset: '日落', hourly: '未来48小时',
      daily: '{n}天预报', today: '今天', air: '空气质量', alerts: '天气预警', saved: '已保存地点', save: '保存地点', saveDone: '已保存', remove: '移除', compare: '比较已保存地点',
      place: '地点', hiLo: '最高 / 最低', map: '全球天气地图', updated: '更新于 {t}', refresh: '刷新', loading: '正在加载天气…', units: '单位', theme: '主题', auto: '自动', light: '浅色',
      dark: '深色', language: '语言', open: '打开 Aiva 天气', destination: '目的地天气', layers: '图层', storms: '风暴', show: '显示本地天气', sources: '数据来源' },
    es: { title: 'Aiva Tiempo', tagline: 'Tiempo en directo, previsiones, avisos y mapas de cualquier lugar del mundo', search: 'Busca una ciudad, pueblo o lugar…', myLoc: 'Mi ubicación',
      now: 'Ahora', feels: 'Sensación', humidity: 'Humedad', pressure: 'Presión', wind: 'Viento', gusts: 'Rachas', visibility: 'Visibilidad', uv: 'Índice UV', cloud: 'Nubosidad',
      precip: 'Precipitación', rainChance: 'Prob. de lluvia', sunrise: 'Amanecer', sunset: 'Atardecer', hourly: 'Próximas 48 horas', daily: 'Previsión de {n} días', today: 'Hoy',
      air: 'Calidad del aire', alerts: 'Avisos meteorológicos', saved: 'Lugares guardados', save: 'Guardar lugar', saveDone: 'Guardado', remove: 'Quitar', compare: 'Comparar lugares',
      place: 'Lugar', hiLo: 'Máx. / mín.', map: 'Mapa meteorológico mundial', updated: 'Actualizado {t}', refresh: 'Actualizar', loading: 'Cargando el tiempo…', units: 'Unidades',
      theme: 'Tema', auto: 'Auto', light: 'Claro', dark: 'Oscuro', language: 'Idioma', open: 'Abrir Aiva Tiempo', destination: 'El tiempo en tu destino', layers: 'Capas', storms: 'Tormentas',
      show: 'Ver el tiempo local', sources: 'Fuentes' },
    fr: { title: 'Aiva Météo', tagline: 'Météo en direct, prévisions, alertes et cartes partout dans le monde', search: 'Rechercher une ville, un village ou un lieu…', myLoc: 'Ma position',
      now: 'Maintenant', feels: 'Ressenti', humidity: 'Humidité', pressure: 'Pression', wind: 'Vent', gusts: 'Rafales', visibility: 'Visibilité', uv: 'Indice UV', cloud: 'Nébulosité',
      precip: 'Précipitations', rainChance: 'Risque de pluie', sunrise: 'Lever du soleil', sunset: 'Coucher du soleil', hourly: '48 prochaines heures', daily: 'Prévisions sur {n} jours',
      today: 'Aujourd’hui', air: 'Qualité de l’air', alerts: 'Alertes météo', saved: 'Lieux enregistrés', save: 'Enregistrer', saveDone: 'Enregistré', remove: 'Retirer', compare: 'Comparer les lieux',
      place: 'Lieu', hiLo: 'Max. / min.', map: 'Carte météo mondiale', updated: 'Mis à jour {t}', refresh: 'Actualiser', loading: 'Chargement de la météo…', units: 'Unités', theme: 'Thème',
      auto: 'Auto', light: 'Clair', dark: 'Sombre', language: 'Langue', open: 'Ouvrir Aiva Météo', destination: 'Météo à destination', layers: 'Calques', storms: 'Tempêtes',
      show: 'Afficher la météo locale', sources: 'Sources' },
    de: { title: 'Aiva Wetter', tagline: 'Live-Wetter, Vorhersagen, Warnungen und Karten für jeden Ort der Welt', search: 'Stadt, Ort oder Region suchen…', myLoc: 'Mein Standort',
      now: 'Jetzt', feels: 'Gefühlt', humidity: 'Luftfeuchte', pressure: 'Luftdruck', wind: 'Wind', gusts: 'Böen', visibility: 'Sicht', uv: 'UV-Index', cloud: 'Bewölkung',
      precip: 'Niederschlag', rainChance: 'Regenwahrsch.', sunrise: 'Sonnenaufgang', sunset: 'Sonnenuntergang', hourly: 'Nächste 48 Stunden', daily: '{n}-Tage-Vorhersage', today: 'Heute',
      air: 'Luftqualität', alerts: 'Wetterwarnungen', saved: 'Gespeicherte Orte', save: 'Ort speichern', saveDone: 'Gespeichert', remove: 'Entfernen', compare: 'Orte vergleichen',
      place: 'Ort', hiLo: 'Max. / Min.', map: 'Weltwetterkarte', updated: 'Aktualisiert {t}', refresh: 'Aktualisieren', loading: 'Wetter wird geladen…', units: 'Einheiten', theme: 'Design',
      auto: 'Auto', light: 'Hell', dark: 'Dunkel', language: 'Sprache', open: 'Aiva Wetter öffnen', destination: 'Wetter am Reiseziel', layers: 'Ebenen', storms: 'Stürme',
      show: 'Lokales Wetter anzeigen', sources: 'Quellen' }
  };
  const COND = {
    en: { clear: 'Clear', 'mostly-clear': 'Mostly clear', 'partly-cloudy': 'Partly cloudy', cloudy: 'Cloudy', fog: 'Fog', drizzle: 'Drizzle', 'freezing-drizzle': 'Freezing drizzle',
      'rain-light': 'Light rain', rain: 'Rain', 'rain-heavy': 'Heavy rain', showers: 'Showers', 'freezing-rain': 'Freezing rain', sleet: 'Sleet', 'snow-light': 'Light snow', snow: 'Snow',
      'snow-heavy': 'Heavy snow', 'snow-showers': 'Snow showers', thunder: 'Thunderstorms', 'thunder-hail': 'Thunderstorms with hail' },
    ar: { clear: 'صافٍ', 'mostly-clear': 'صافٍ غالبًا', 'partly-cloudy': 'غائم جزئيًا', cloudy: 'غائم', fog: 'ضباب', drizzle: 'رذاذ', 'rain-light': 'مطر خفيف', rain: 'مطر', 'rain-heavy': 'مطر غزير',
      showers: 'زخات', sleet: 'مطر مع ثلج', 'snow-light': 'ثلج خفيف', snow: 'ثلج', 'snow-heavy': 'ثلج كثيف', 'snow-showers': 'زخات ثلجية', thunder: 'عواصف رعدية', 'thunder-hail': 'عواصف رعدية مع برد' },
    ckb: { clear: 'ساماڵ', 'mostly-clear': 'زۆربەی ساماڵ', 'partly-cloudy': 'نیمچە هەور', cloudy: 'هەوراوی', fog: 'تەم', drizzle: 'نمە باران', 'rain-light': 'بارانی سووک', rain: 'باران',
      'rain-heavy': 'بارانی بەخوڕ', showers: 'ڕێژنە', sleet: 'باران و بەفر', 'snow-light': 'بەفری سووک', snow: 'بەفر', 'snow-heavy': 'بەفری قورس', thunder: 'هەورەتریشقە', 'thunder-hail': 'هەورەتریشقە و تەرزە' },
    tr: { clear: 'Açık', 'mostly-clear': 'Çoğunlukla açık', 'partly-cloudy': 'Parçalı bulutlu', cloudy: 'Bulutlu', fog: 'Sis', drizzle: 'Çisenti', 'rain-light': 'Hafif yağmur', rain: 'Yağmur',
      'rain-heavy': 'Şiddetli yağmur', showers: 'Sağanak', sleet: 'Karla karışık yağmur', 'snow-light': 'Hafif kar', snow: 'Kar', 'snow-heavy': 'Yoğun kar', 'snow-showers': 'Kar sağanağı', thunder: 'Gök gürültülü fırtına', 'thunder-hail': 'Dolu ile fırtına' },
    zh: { clear: '晴', 'mostly-clear': '大部晴朗', 'partly-cloudy': '多云间晴', cloudy: '阴', fog: '雾', drizzle: '毛毛雨', 'rain-light': '小雨', rain: '中雨', 'rain-heavy': '大雨', showers: '阵雨',
      sleet: '雨夹雪', 'snow-light': '小雪', snow: '中雪', 'snow-heavy': '大雪', 'snow-showers': '阵雪', thunder: '雷阵雨', 'thunder-hail': '雷阵雨伴冰雹' },
    es: { clear: 'Despejado', 'mostly-clear': 'Mayormente despejado', 'partly-cloudy': 'Parcialmente nublado', cloudy: 'Nublado', fog: 'Niebla', drizzle: 'Llovizna', 'rain-light': 'Lluvia débil',
      rain: 'Lluvia', 'rain-heavy': 'Lluvia fuerte', showers: 'Chubascos', sleet: 'Aguanieve', 'snow-light': 'Nieve débil', snow: 'Nieve', 'snow-heavy': 'Nevada fuerte', thunder: 'Tormentas', 'thunder-hail': 'Tormentas con granizo' },
    fr: { clear: 'Dégagé', 'mostly-clear': 'Plutôt dégagé', 'partly-cloudy': 'Partiellement nuageux', cloudy: 'Nuageux', fog: 'Brouillard', drizzle: 'Bruine', 'rain-light': 'Pluie faible',
      rain: 'Pluie', 'rain-heavy': 'Forte pluie', showers: 'Averses', sleet: 'Pluie et neige', 'snow-light': 'Neige faible', snow: 'Neige', 'snow-heavy': 'Fortes chutes de neige', thunder: 'Orages', 'thunder-hail': 'Orages avec grêle' },
    de: { clear: 'Klar', 'mostly-clear': 'Überwiegend klar', 'partly-cloudy': 'Teilweise bewölkt', cloudy: 'Bewölkt', fog: 'Nebel', drizzle: 'Nieselregen', 'rain-light': 'Leichter Regen',
      rain: 'Regen', 'rain-heavy': 'Starkregen', showers: 'Schauer', sleet: 'Schneeregen', 'snow-light': 'Leichter Schnee', snow: 'Schnee', 'snow-heavy': 'Starker Schneefall', thunder: 'Gewitter', 'thunder-hail': 'Gewitter mit Hagel' }
  };
  const LANGS = [['en', 'English'], ['ar', 'العربية'], ['ckb', 'کوردی (سۆرانی)'], ['tr', 'Türkçe'], ['zh', '中文'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch']];
  const RTL = new Set(['ar', 'ckb']);
  const pickLang = () => {
    const ok = (l) => l && T[l] ? l : (l && T[String(l).split('-')[0]] ? String(l).split('-')[0] : null);
    let site = null; try { site = localStorage.getItem('aiva-translate-lang'); } catch {}
    return ok(store.get('aiva-weather-lang', null)) || ok(site) || ok(document.documentElement.lang) || ok(navigator.language) || 'en';
  };
  /* UK by default: London until the customer picks a place, saves one or allows their location. Nothing else is preloaded. */
  const UK_DEFAULT = { name: 'London', admin: 'England', country: 'United Kingdom', cc: 'GB', lat: 51.507, lon: -0.128, tz: 'Europe/London', regions: ['London'], isDefault: true };
  const S = {
    lang: pickLang(), units: store.get('aiva-weather-units', null) || (/^en-US|^en-LR|^my/.test(navigator.language || '') ? 'f' : 'c'),
    wind: store.get('aiva-weather-wind', null), theme: store.get('aiva-weather-theme', 'auto'),
    place: store.get('aiva-weather-place', null) || UK_DEFAULT, saved: store.get('aiva-weather-saved', []), data: null, seq: 0, timer: null, lastOk: null
  };
  if (!S.wind) S.wind = S.units === 'f' ? 'mph' : 'kmh';
  const t = (k, vars) => { let s = (T[S.lang] && T[S.lang][k]) ?? T.en[k] ?? k; if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace('{' + a + '}', b); return s; };
  const cond = (c) => (COND[S.lang] && COND[S.lang][c]) || COND.en[c] || '—';
  const loc = () => { const nav = navigator.language || ''; if (nav.split('-')[0].toLowerCase() === S.lang) return nav; return { ckb: 'ckb-IQ', zh: 'zh-CN', en: 'en-GB' }[S.lang] || S.lang; };

  /* ---------- Units and formatting ---------- */
  const imperial = () => S.units === 'f';
  const temp = (c) => (c === null || c === undefined ? '—' : Math.round(imperial() ? c * 9 / 5 + 32 : c) + '°');
  const windV = (k) => (k === null || k === undefined ? null : { kmh: k, mph: k / 1.609344, ms: k / 3.6, kt: k / 1.852 }[S.wind]);
  const windU = () => ({ kmh: 'km/h', mph: 'mph', ms: 'm/s', kt: 'kn' }[S.wind]);
  const wind = (k) => (k === null || k === undefined ? '—' : `${Math.round(windV(k))} ${windU()}`);
  const mm = (v) => (v === null || v === undefined ? '—' : imperial() ? `${(v / 25.4).toFixed(2)} in` : `${v < 10 ? v.toFixed(1) : Math.round(v)} mm`);
  const press = (v) => (v === null || v === undefined ? '—' : imperial() ? `${(v * 0.02953).toFixed(2)} inHg` : `${Math.round(v)} hPa`);
  const dist = (km) => (km === null || km === undefined ? '—' : imperial() ? `${Math.round(km / 1.609344)} mi` : `${Math.round(km)} km`);
  const pct = (v) => (v === null || v === undefined ? '—' : Math.round(v) + '%');
  const compass = (deg) => { if (deg === null || deg === undefined || deg === 'variable') return deg === 'variable' ? '↻' : ''; const k = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((deg % 360) + 360) % 360 / 45) % 8]; return (T[S.lang]?.dir || T.en.dir)[k] || k; };
  const tz = () => S.data?.forecast?.timezone || undefined;
  const fmt = (iso, o, zone = tz()) => { if (!iso) return '—'; try { return new Intl.DateTimeFormat(loc(), { ...(zone ? { timeZone: zone } : {}), ...o }).format(new Date(iso)); } catch { return new Date(iso).toLocaleString(); } };
  const hm = (iso, zone) => fmt(iso, { hour: '2-digit', minute: '2-digit' }, zone);
  const hourLbl = (iso) => fmt(iso, { hour: 'numeric' });
  const dayLbl = (date) => { try { return new Intl.DateTimeFormat(loc(), { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z')); } catch { return date; } };
  const ago = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); try { return new Intl.RelativeTimeFormat(loc(), { numeric: 'auto' }).format(-m, 'minute'); } catch { return m + ' min ago'; } };
  const placeName = (p) => p ? [p.name, p.admin && p.admin !== p.name ? p.admin.split(',')[0] : '', p.country].filter(Boolean).join(', ') : '';

  /* ---------- API ---------- */
  const memo = new Map();
  async function api(path, params = {}, maxAge = 120e3) {
    const q = new URLSearchParams({ ...params, lang: S.lang }).toString();
    const key = path + '?' + q, hit = memo.get(key);
    if (hit && Date.now() - hit.at < maxAge) return hit.d;
    const r = await fetch(`${API}/${path}?${q}`, { signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || t('error')), { status: r.status, data: d });
    memo.set(key, { at: Date.now(), d });
    return d;
  }
  const fcParams = (p) => ({ lat: p.lat, lon: p.lon, cc: p.cc || '', ...(p.tz ? { tz: p.tz } : {}) });

  /* ---------- Animated icons (SVG + CSS; motion off when the user prefers reduced motion) ---------- */
  const CLOUD = 'M18.5 40h28a9 9 0 0 0 1.2-17.9A13 13 0 0 0 23 19.6 10.2 10.2 0 0 0 18.5 40z';
  function icon(c, isDay = true, size = 64, attrs = '') {
    const sun = `<g class="aw-sun"><circle cx="24" cy="22" r="8.5" fill="#f6c343"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="24" y1="7" x2="24" y2="10.5" stroke="#f6c343" stroke-width="2.6" stroke-linecap="round" transform="rotate(${a} 24 22)"/>`).join('')}</g>`;
    const moon = '<path class="aw-moon" d="M29 9.5a12.5 12.5 0 1 0 9.6 19.8A10.4 10.4 0 0 1 29 9.5z" fill="#c9d4ea"/>';
    const sky = isDay === false ? moon : sun;
    const cloud = (fill = '#dfe6f1', cls = 'aw-cloud') => `<path class="${cls}" d="${CLOUD}" fill="${fill}" stroke="#b8c3d6" stroke-width="1"/>`;
    const drops = (n, heavy) => Array.from({ length: n }, (_, i) => `<line class="aw-drop" style="animation-delay:${(i * 0.23).toFixed(2)}s" x1="${22 + i * 7}" y1="45" x2="${19 + i * 7}" y2="${heavy ? 54 : 51}" stroke="#4a90e2" stroke-width="2.4" stroke-linecap="round"/>`).join('');
    const flakes = (n) => Array.from({ length: n }, (_, i) => `<circle class="aw-flake" style="animation-delay:${(i * 0.4).toFixed(1)}s" cx="${21 + i * 8}" cy="48" r="2.3" fill="#9cc3f0"/>`).join('');
    const bolt = '<path class="aw-bolt" d="M33 41l-6 9h5l-3 8 9-11h-5l3-6z" fill="#f6c343"/>';
    let body;
    switch (c) {
      case 'clear': body = isDay === false ? '<g transform="translate(6 6)">' + moon + '</g>' : '<g transform="translate(8 9)">' + sun + '</g>'; break;
      case 'mostly-clear': body = sky + `<g transform="translate(10 12) scale(.8)">${cloud()}</g>`; break;
      case 'partly-cloudy': body = sky + cloud(); break;
      case 'cloudy': body = `<g transform="translate(-6 -6) scale(.8)">${cloud('#c5cfdf', 'aw-cloud aw-slow')}</g>` + cloud(); break;
      case 'fog': body = cloud('#d5dce7') + [44, 50, 56].map((y, i) => `<line class="aw-fog" style="animation-delay:${i * 0.5}s" x1="14" y1="${y}" x2="50" y2="${y}" stroke="#aab6c9" stroke-width="2.6" stroke-linecap="round"/>`).join(''); break;
      case 'drizzle': case 'freezing-drizzle': case 'rain-light': body = cloud() + drops(2); break;
      case 'rain': case 'showers': case 'freezing-rain': body = (c === 'showers' ? sky : '') + cloud() + drops(3); break;
      case 'rain-heavy': body = cloud('#c5cfdf') + drops(4, true); break;
      case 'sleet': body = cloud() + drops(2) + `<circle class="aw-flake" cx="40" cy="49" r="2.3" fill="#9cc3f0"/>`; break;
      case 'snow-light': body = cloud() + flakes(2); break;
      case 'snow': case 'snow-showers': body = cloud() + flakes(3); break;
      case 'snow-heavy': body = cloud('#c5cfdf') + flakes(4); break;
      case 'thunder': case 'thunder-hail': body = cloud('#aeb9cc') + bolt + drops(2); break;
      default: body = cloud('#e4e8ef');
    }
    return `<svg class="aw-icon" viewBox="0 0 64 64" width="${size}" height="${size}" ${attrs} role="img" aria-label="${esc(cond(c))}">${body}</svg>`;
  }

  /* ---------- Styles (scoped to .aw) ---------- */
  const CSS = `.aw{--aw-bg:#fff;--aw-card:#fff;--aw-ink:#19233a;--aw-muted:#627089;--aw-line:#e3e8ef;--aw-soft:#f4f6fa;--aw-accent:#b27f28;--aw-navy:#0c1530;color:var(--aw-ink)}
.aw.aw-dark{--aw-bg:#0b1222;--aw-card:#131d33;--aw-ink:#e8edf7;--aw-muted:#9aa7c0;--aw-line:#24314d;--aw-soft:#1a2540;--aw-accent:#e8bc68}
.aw.aw-dark{background:var(--aw-bg);border-radius:20px;padding:10px}
.aw *{box-sizing:border-box}.aw button,.aw select,.aw input{font:inherit;color:inherit}
.aw-card{background:var(--aw-card);border:1px solid var(--aw-line);border-radius:18px;padding:16px;margin:0 0 14px;box-shadow:0 6px 22px #0b17340a}
.aw-head{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px}
.aw-head h2{margin:0;font-size:22px}.aw-head p{margin:2px 0 0;color:var(--aw-muted);font-size:13px}
.aw-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;position:relative}
.aw-search{flex:1 1 260px;position:relative}.aw-search input{width:100%;padding:12px 14px;border:1px solid var(--aw-line);border-radius:14px;background:var(--aw-soft);font-size:16px}
.aw-sugg{position:absolute;z-index:20;left:0;right:0;top:calc(100% + 4px);background:var(--aw-card);border:1px solid var(--aw-line);border-radius:14px;box-shadow:0 14px 34px #0b173426;overflow:hidden}
.aw-sugg button{display:block;width:100%;text-align:start;border:0;background:none;padding:11px 14px;border-bottom:1px solid var(--aw-line)}
.aw-sugg button:hover,.aw-sugg button:focus{background:var(--aw-soft)}.aw-sugg small{color:var(--aw-muted)}
.aw-btn{border:1px solid var(--aw-line);background:var(--aw-card);border-radius:12px;padding:10px 13px;font-weight:700;cursor:pointer;min-height:44px}
.aw-btn.gold{background:var(--aw-navy);color:#fff;border-color:var(--aw-navy)}.aw-dark .aw-btn.gold{background:var(--aw-accent);color:#0b1222}
.aw-sel{border:1px solid var(--aw-line);background:var(--aw-card);border-radius:12px;padding:9px 10px;min-height:44px}
.aw-now{display:grid;grid-template-columns:auto 1fr;gap:6px 18px;align-items:center}
.aw-temp{font-size:64px;font-weight:800;line-height:1;letter-spacing:-2px}.aw-cond{font-size:18px;font-weight:700}
.aw-place{font-size:15px;font-weight:800;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.aw-star{border:0;background:none;font-size:22px;cursor:pointer;color:var(--aw-accent);min-width:44px;min-height:44px}
.aw-tag{display:inline-block;font-size:11px;font-weight:800;letter-spacing:.3px;border-radius:999px;padding:3px 8px;background:var(--aw-soft);color:var(--aw-muted)}
.aw-tag.obs{background:#e4f6ee;color:#0d6b4c}.aw-dark .aw-tag.obs{background:#0f3b2d;color:#7fe0b8}
.aw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:9px;margin-top:14px}
.aw-cell{background:var(--aw-soft);border-radius:13px;padding:10px 12px}.aw-cell small{display:block;color:var(--aw-muted);font-size:12px}.aw-cell b{font-size:17px}
.aw-cell em{display:block;font-style:normal;color:var(--aw-muted);font-size:11px;margin-top:2px}
.aw-mini{color:var(--aw-muted);font-size:12.5px;line-height:1.5}.aw-mini a{color:inherit}
.aw-h3{margin:0 0 10px;font-size:16px;display:flex;justify-content:space-between;gap:8px;align-items:center}
.aw-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;padding-bottom:6px}
.aw-chart text{font-size:11px;fill:var(--aw-muted)}.aw-chart .t{fill:var(--aw-ink);font-weight:700;font-size:12px}
.aw-days{display:grid;gap:4px}.aw-day{display:grid;grid-template-columns:78px 40px 1fr 62px;gap:8px;align-items:center;padding:6px 4px;border-bottom:1px solid var(--aw-line)}
.aw-day:last-child{border-bottom:0}.aw-day .nm{font-weight:700;font-size:14px}.aw-day .pp{font-size:12px;color:#3a7bd5;font-weight:700;text-align:end}
.aw-range{position:relative;height:8px;background:var(--aw-soft);border-radius:9px}.aw-range i{position:absolute;top:0;bottom:0;border-radius:9px;background:linear-gradient(90deg,#61a8ff,#f6c343,#f0804a)}
.aw-rl{display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:3px}.aw-day.hl{background:#fff6e3;border-radius:10px}.aw-dark .aw-day.hl{background:#2c2614}
.aw-alert{border-radius:14px;padding:12px 14px;margin:0 0 8px;border-inline-start:6px solid #f0b400;background:#fff8e0}
.aw-alert.Severe,.aw-alert.red{border-color:#d93025;background:#fdecea}.aw-alert.Extreme{border-color:#8e0000;background:#fbe3e3}.aw-alert.Minor{border-color:#2e9e5b;background:#eaf7ef}
.aw-dark .aw-alert{background:#2a2410}.aw-dark .aw-alert.Severe,.aw-dark .aw-alert.Extreme{background:#3a1414}.aw-dark .aw-alert.Minor{background:#10301f}
.aw-alert b{display:block}.aw-alert details{margin-top:6px;font-size:13px;white-space:pre-line}
.aw-table{width:100%;border-collapse:collapse;font-size:14px}.aw-table th,.aw-table td{padding:8px 6px;border-bottom:1px solid var(--aw-line);text-align:start;vertical-align:middle}
.aw-table th{font-size:12px;color:var(--aw-muted)}
.aw-map{position:relative;height:440px;border-radius:16px;overflow:hidden;background:#aad3df;touch-action:none;user-select:none;cursor:grab}
.aw-map.drag{cursor:grabbing}.aw-map img{position:absolute;width:256px;height:256px;max-width:none;pointer-events:none}
.aw-map .base img{image-rendering:auto}.aw-dark .aw-map .base{filter:invert(1) hue-rotate(180deg) brightness(.85) contrast(.9)}
.aw-map canvas{position:absolute;left:0;top:0;pointer-events:none}
.aw-mk{position:absolute;transform:translate(-50%,-50%);font-size:11px;font-weight:800;padding:2px 5px;border-radius:7px;color:#10182b;background:#fff;box-shadow:0 1px 4px #0005;white-space:nowrap;pointer-events:auto;cursor:pointer}
.aw-storm{position:absolute;transform:translate(-50%,-50%);font-size:26px;pointer-events:auto;cursor:pointer;filter:drop-shadow(0 1px 2px #0008)}
.aw-pin{position:absolute;transform:translate(-50%,-100%);font-size:24px;pointer-events:none}
.aw-zoom{position:absolute;right:10px;top:10px;display:grid;gap:6px;z-index:3}.aw-zoom button{width:40px;height:40px;border-radius:11px;border:1px solid #0002;background:#fff;color:#10182b;font-size:20px;font-weight:800;cursor:pointer}
.aw-attr{position:absolute;right:0;bottom:0;z-index:3;background:#ffffffd0;color:#334;font-size:10.5px;padding:2px 6px;border-top-left-radius:8px;max-width:92%}
.aw-attr a{color:inherit}.aw-pop{position:absolute;z-index:4;left:10px;bottom:28px;max-width:290px;background:#fff;color:#10182b;border-radius:12px;padding:10px 12px;box-shadow:0 8px 24px #0004;font-size:13px}
.aw-chips{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}.aw-chip{border:1px solid var(--aw-line);background:var(--aw-card);border-radius:999px;padding:8px 12px;font-size:13px;font-weight:700;cursor:pointer;min-height:40px}
.aw-chip[aria-pressed="true"]{background:var(--aw-navy);color:#fff;border-color:var(--aw-navy)}.aw-dark .aw-chip[aria-pressed="true"]{background:var(--aw-accent);color:#0b1222}
.aw-chip[disabled]{opacity:.45;cursor:not-allowed}.aw-settings summary{list-style:none;display:inline-flex;align-items:center;gap:6px}.aw-settings summary::-webkit-details-marker{display:none}.aw-rl .aw-mini{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 6px;min-width:0}.aw-head:empty{display:none}.aw-feels{font-size:.38em;font-weight:600;opacity:.85;white-space:nowrap;vertical-align:middle}.aw-settings[open]{flex-basis:100%}
.aw-legend{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--aw-muted);flex-wrap:wrap}.aw-legend i{display:inline-block;width:160px;height:9px;border-radius:9px}
.aw-dash{display:flex;gap:14px;align-items:center;flex-wrap:wrap}.aw-dash .aw-temp{font-size:44px}
.aw-sk{background:linear-gradient(90deg,var(--aw-soft),var(--aw-line),var(--aw-soft));background-size:200% 100%;animation:aw-sh 1.3s infinite;border-radius:12px;height:16px;margin:8px 0}
@keyframes aw-sh{to{background-position:-200% 0}}
.aw-icon .aw-sun{transform-origin:24px 22px;animation:aw-spin 18s linear infinite}.aw-icon .aw-cloud{animation:aw-drift 6s ease-in-out infinite alternate}
.aw-icon .aw-slow{animation-duration:9s}.aw-icon .aw-drop{animation:aw-fall 1.1s linear infinite}.aw-icon .aw-flake{animation:aw-snow 2.4s linear infinite}
.aw-icon .aw-bolt{animation:aw-flash 2.6s steps(1) infinite}.aw-icon .aw-fog{animation:aw-drift 4s ease-in-out infinite alternate}.aw-icon .aw-moon{animation:aw-glow 5s ease-in-out infinite alternate}
@keyframes aw-spin{to{transform:rotate(360deg)}}@keyframes aw-drift{to{transform:translateX(3px)}}@keyframes aw-fall{0%{transform:translateY(-4px);opacity:0}30%{opacity:1}100%{transform:translateY(7px);opacity:0}}
@keyframes aw-snow{0%{transform:translate(0,-4px);opacity:0}30%{opacity:1}100%{transform:translate(2px,9px);opacity:0}}@keyframes aw-flash{0%,88%{opacity:1}90%,94%{opacity:.15}96%{opacity:1}}@keyframes aw-glow{to{opacity:.8}}
@media(prefers-reduced-motion:reduce){.aw-icon *{animation:none!important}.aw-sk{animation:none}}
@media(max-width:640px){.aw-chips{flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;padding-bottom:4px}.aw-chip{flex:none}.aw-temp{font-size:52px}.aw-map{height:360px}.aw-day{grid-template-columns:64px 34px 1fr 52px}.aw-card{padding:13px}.aw-hide-sm{display:none}}
.aw[dir="rtl"] .aw-range i{background:linear-gradient(270deg,#61a8ff,#f6c343,#f0804a)}`;
  function injectCss() { if ($('aw-css')) return; const s = document.createElement('style'); s.id = 'aw-css'; s.textContent = CSS; document.head.appendChild(s); }

  /* ---------- Theme ---------- */
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const isDark = () => S.theme === 'dark' || (S.theme === 'auto' && !!mq?.matches);
  function applyTheme(root) { root.classList.toggle('aw-dark', isDark()); }
  function applyLang(root) {
    root.setAttribute('lang', S.lang); root.setAttribute('dir', RTL.has(S.lang) ? 'rtl' : 'ltr');
    /* The website's page translator should leave our own translated text alone; languages we don't ship stay translatable. */
    if (T[S.lang] && S.lang !== 'en') root.setAttribute('translate', 'no'); else root.removeAttribute('translate');
  }

  /* ---------- Section ---------- */
  let root = null;
  function mountSection(host) {
    root = document.createElement('div');
    root.className = 'aw';
    host.appendChild(root);
    applyTheme(root); applyLang(root);
    const titled = !host.classList.contains('panel') && host.dataset.aivaWeather !== 'page';
    root.innerHTML = `${titled ? `<div class="aw-head"><div><h2>🌦️ ${esc(t('title'))}</h2><p>${esc(t('tagline'))}</p></div>` : ''}
      <div class="aw-bar" style="margin-bottom:12px"><div class="aw-search"><input id="awQ" type="search" autocomplete="off" enterkeyhint="search" maxlength="120" placeholder="${esc(t('search'))}" aria-label="${esc(t('search'))}"><div class="aw-sugg" id="awSugg" hidden role="listbox"></div></div>
        <button class="aw-btn gold" type="button" id="awGeo">📍 ${esc(t('myLoc'))}</button><button class="aw-btn" type="button" id="awRefresh" aria-label="${esc(t('refresh'))}">↻</button><details class="aw-settings"><summary class="aw-btn" aria-label="${esc(t('units'))} · ${esc(t('theme'))} · ${esc(t('language'))}">⚙️ <span class="aw-hide-sm">${esc(t('units'))} · ${esc(t('theme'))} · ${esc(t('language'))}</span></summary><div class="aw-bar" style="margin-top:8px">
        <select class="aw-sel" id="awUnits" aria-label="${esc(t('units'))}"><option value="c">°C</option><option value="f">°F</option></select>
        <select class="aw-sel" id="awWind" aria-label="${esc(t('wind'))}"><option value="kmh">km/h</option><option value="mph">mph</option><option value="ms">m/s</option><option value="kt">kn</option></select>
        <select class="aw-sel" id="awTheme" aria-label="${esc(t('theme'))}"><option value="auto">◐ ${esc(t('auto'))}</option><option value="light">☀️ ${esc(t('light'))}</option><option value="dark">🌙 ${esc(t('dark'))}</option></select>
        <select class="aw-sel" id="awLang" aria-label="${esc(t('language'))}">${LANGS.map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('')}</select></div></details></div>
      <div id="awStatus" class="aw-mini" role="status" aria-live="polite"></div>
      <div id="awAlerts"></div><div id="awNow"></div><div id="awHourly"></div><div id="awDaily"></div><div id="awAir"></div>
      <div class="aw-card" id="awMapCard"><h3 class="aw-h3">🗺️ ${esc(t('map'))}<span class="aw-mini">${esc(t('tapMap'))}</span></h3><div id="awMapChips" class="aw-chips"></div><div class="aw-map" id="awMap"></div><div id="awLegend" class="aw-legend" style="margin-top:8px"></div><div id="awMapNote" class="aw-mini"></div></div>
      <div class="aw-card" id="awCompare"></div><div id="awSources" class="aw-mini" style="padding:0 4px 10px"></div>`;
    $('awUnits').value = S.units; $('awWind').value = S.wind; $('awTheme').value = S.theme; $('awLang').value = S.lang;
    $('awUnits').onchange = (e) => { S.units = e.target.value; S.wind = S.units === 'f' ? 'mph' : 'kmh'; $('awWind').value = S.wind; store.set('aiva-weather-units', S.units); store.set('aiva-weather-wind', S.wind); rerender(); };
    $('awWind').onchange = (e) => { S.wind = e.target.value; store.set('aiva-weather-wind', S.wind); rerender(); };
    $('awTheme').onchange = (e) => { S.theme = e.target.value; store.set('aiva-weather-theme', S.theme); document.querySelectorAll('.aw').forEach(applyTheme); };
    $('awLang').onchange = (e) => { S.lang = e.target.value; store.set('aiva-weather-lang', S.lang); memo.clear(); host.innerHTML = ''; mountSection(host); if (S.place) load(S.place); renderDash(); };
    mq?.addEventListener?.('change', () => document.querySelectorAll('.aw').forEach(applyTheme));
    $('awGeo').onclick = useMyLocation;
    $('awRefresh').onclick = () => { memo.clear(); if (S.place) load(S.place, { force: true }); };
    setupSearch($('awQ'), $('awSugg'), (p) => { $('awQ').value = ''; load(p); MAP.focus(p, 8); });
    MAP.mount($('awMap'), $('awMapChips'), $('awLegend'), $('awMapNote'));
    renderCompare();
    if (!S.place) $('awNow').innerHTML = `<div class="aw-card"><p class="aw-mini" style="margin:0">${esc(t('dashboardHint'))}. ${esc(t('search'))}</p></div>`;
  }

  /* Place search with suggestions (debounced). */
  function setupSearch(input, list, onPick) {
    let tm = null, seq = 0, items = [];
    const close = () => { list.hidden = true; list.innerHTML = ''; };
    const run = async () => {
      const q = input.value.trim(); if (q.length < 2) return close();
      const my = ++seq;
      try {
        const d = await api('search', { q }, 3600e3); if (my !== seq) return;
        items = d.results || [];
        list.innerHTML = items.length ? items.map((p, i) => `<button type="button" role="option" data-i="${i}">${esc(p.name)} <small>${esc([p.admin, p.country].filter(Boolean).join(', '))}</small></button>`).join('')
          : `<div class="aw-mini" style="padding:11px 14px">${esc(t('noResults'))}</div>`;
        list.hidden = false;
      } catch (e) { if (my === seq) { list.innerHTML = `<div class="aw-mini" style="padding:11px 14px">${esc(e.message)}</div>`; list.hidden = false; } }
    };
    input.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(run, 320); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(tm); if (items.length && !list.hidden) { onPick(items[0]); close(); } else run(); } if (e.key === 'Escape') close(); });
    list.addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (!b) return; onPick(items[Number(b.dataset.i)]); close(); });
    document.addEventListener('click', (e) => { if (!list.contains(e.target) && e.target !== input) close(); });
  }

  function useMyLocation() {
    const st = $('awStatus');
    if (!navigator.geolocation) { if (st) st.textContent = t('locNone'); return; }
    if (st) st.textContent = t('locating');
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const lat = Math.round(pos.coords.latitude * 1000) / 1000, lon = Math.round(pos.coords.longitude * 1000) / 1000;
      let p = { name: `${lat}, ${lon}`, lat, lon, cc: '', mine: true };
      try { const r = await api('place', { lat, lon }, 864e5); p = { ...r, lat, lon, mine: true }; } catch {}
      try { p.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {}
      store.set('aiva-weather-home', p);
      if (st) st.textContent = '';
      load(p); MAP.focus(p, 8); renderDash(p);
    }, (err) => { if (st) st.textContent = err.code === 1 ? t('locDenied') : t('locNone'); }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  }

  /* Load everything for a place. Each part fails on its own, with its own honest message, and every result is
     kept with the place it was asked for: a stale forecast is only reused for that same place. */
  const samePlace = (a, b) => !!a && !!b && Math.abs(a.lat - b.lat) < 0.005 && Math.abs(a.lon - b.lon) < 0.005;
  async function load(p, { force = false } = {}) {
    if (!p || !root) return;
    const changed = !samePlace(S.place, p);
    S.place = p; store.set('aiva-weather-place', p);
    /* Without a home location the Home card follows the chosen place, so its Open button never brings back an older one. */
    if (changed && !store.get('aiva-weather-home', null)) renderDash();
    const my = ++S.seq;
    const same = !!S.data && samePlace(S.data.place, p);
    if (!same || force) { $('awNow').innerHTML = `<div class="aw-card"><div class="aw-sk" style="width:40%"></div><div class="aw-sk" style="height:60px;width:60%"></div><div class="aw-sk"></div></div>`; }
    if (!same) { $('awAlerts').innerHTML = $('awAir').innerHTML = ''; }
    const age = force ? 0 : 120e3;
    const fc = api('forecast', fcParams(p), age);
    const obs = api('observations', { lat: p.lat, lon: p.lon }, age).catch((e) => ({ error: e.message }));
    const regions = (p.regions || [p.admin, p.name]).filter(Boolean).join('|');
    const al = api('alerts', { lat: p.lat, lon: p.lon, cc: p.cc || '', regions }, age).catch((e) => ({ error: e.message }));
    const aq = api('air', { lat: p.lat, lon: p.lon }, age).catch(() => ({ available: false, reason: 'provider-error' }));
    let forecast = null, fcError = null;
    try { forecast = await fc; } catch (e) { fcError = e; }
    if (my !== S.seq) return;
    if (forecast) {
      S.data = { place: p, forecast, obs: null, alerts: null, air: null, at: new Date().toISOString() }; S.lastOk = S.data.at;
      renderNow(); renderHourly(); renderDaily(); renderSources();
      $('awStatus').textContent = '';
    } else if (same && S.data.forecast) {
      /* Same place: keep the last good forecast on screen and say how old it is. */
      $('awStatus').textContent = t('stale', { t: hm(new Date().toISOString(), null), u: hm(S.lastOk, null) });
    } else {
      /* New place: no forecast to show, but its warnings, observations and air quality still load below. */
      S.data = { place: p, forecast: null, obs: null, alerts: null, air: null, at: new Date().toISOString() };
      $('awNow').innerHTML = `<div class="aw-card"><b>${esc(placeName(p))}</b><p class="aw-mini">${esc(fcError?.message || t('error'))}</p></div>`;
      $('awHourly').innerHTML = $('awDaily').innerHTML = '';
    }
    const [o, a, q] = await Promise.all([obs, al, aq]);
    if (my !== S.seq || !S.data || !samePlace(S.data.place, p)) return;
    S.data.obs = o; S.data.alerts = a; S.data.air = q;
    if (S.data.forecast) renderNow();
    renderAlerts(); renderAir();
    MAP.pin(p);
    schedule();
  }
  function schedule() {
    clearTimeout(S.timer);
    S.timer = setTimeout(() => { if (document.visibilityState === 'visible' && S.place && sectionVisible()) load(S.place, { force: true }); else schedule(); }, REFRESH_MS);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.data && Date.now() - Date.parse(S.data.at) > REFRESH_MS && sectionVisible()) load(S.place, { force: true }); });
  const sectionVisible = () => { const s = $('weather'); return !!s && (!s.classList.contains('panel') || s.classList.contains('active')); };
  function rerender() { if (!S.data) return; renderNow(); renderHourly(); renderDaily(); renderAlerts(); renderAir(); renderCompare(); MAP.redrawData(); renderDash(); }

  const isSaved = (p) => S.saved.some((s) => Math.abs(s.lat - p.lat) < 0.01 && Math.abs(s.lon - p.lon) < 0.01);
  function toggleSave(p) {
    if (isSaved(p)) S.saved = S.saved.filter((s) => !(Math.abs(s.lat - p.lat) < 0.01 && Math.abs(s.lon - p.lon) < 0.01));
    else S.saved = [{ name: p.name, admin: p.admin || '', country: p.country || '', cc: p.cc || '', lat: p.lat, lon: p.lon, tz: p.tz || null }, ...S.saved].slice(0, 12);
    store.set('aiva-weather-saved', S.saved); renderNow(); renderCompare(); MAP.redrawData();
  }

  function renderNow() {
    const d = S.data; if (!d || !d.forecast) return;
    const f = d.forecast, c = f.current, today = f.daily[0] || {};
    const station = Array.isArray(d.obs?.stations) ? d.obs.stations[0] : null;
    const cell = (k, v, note) => `<div class="aw-cell"><small>${esc(t(k))}</small><b>${v}</b>${note ? `<em>${esc(note)}</em>` : ''}</div>`;
    const sun = today.polar ? cell('sunrise', today.polar === 'day' ? esc(t('polarDay')) : esc(t('polarNight')), today.sunSource === 'calculated' ? t('sunCalc') : '')
      : cell('sunrise', esc(hm(today.sunrise)), today.sunSource === 'calculated' ? t('sunCalc') : '') + cell('sunset', esc(hm(today.sunset)), today.sunSource === 'calculated' ? t('sunCalc') : '');
    const arrow = (deg) => deg === null || deg === undefined ? '' : `<span aria-hidden="true" style="display:inline-block;transform:rotate(${deg + 180}deg)">↑</span> `;
    let obsHtml;
    if (station) {
      obsHtml = `<div class="aw-card" style="background:var(--aw-soft)"><span class="aw-tag obs">● ${esc(t('observed'))}</span>
        <div style="display:flex;gap:16px;align-items:baseline;flex-wrap:wrap;margin-top:6px"><b style="font-size:28px">${temp(station.temp)}</b>
        <span>${esc(t('wind'))}: ${arrow(typeof station.dir === 'number' ? station.dir : null)}${wind(station.wind)}${station.gust ? ` (${esc(t('gusts'))} ${wind(station.gust)})` : ''}</span>
        <span>${esc(t('humidity'))}: ${pct(station.humidity)}</span>${station.visibility ? `<span>${esc(t('visibility'))}: ${station.visibility.more ? '>' : ''}${dist(station.visibility.km)}</span>` : ''}
        ${station.pressure ? `<span>${esc(t('pressure'))}: ${press(station.pressure)}</span>` : ''}</div>
        <p class="aw-mini" style="margin:6px 0 0">${esc(t('observedAt', { s: `${station.name} (${station.station})`, d: dist(station.distanceKm), t: `${hm(station.time)} · ${ago(station.time)}` }))} · aviationweather.gov (NOAA)</p></div>`;
    } else if (d.obs && !d.obs.error) obsHtml = `<p class="aw-mini">${esc(t('noStation'))}</p>`;
    else obsHtml = '';
    const saved = isSaved(d.place);
    $('awNow').innerHTML = `<div class="aw-card"><div class="aw-place">${d.place.mine ? '📍' : ''} ${esc(placeName(d.place))}<button type="button" class="aw-star" id="awStar" aria-pressed="${saved}" aria-label="${esc(saved ? t('remove') : t('save'))}" title="${esc(saved ? t('saveDone') : t('save'))}">${saved ? '★' : '☆'}</button></div>
      <div class="aw-now">${icon(c.condition, c.isDay, 96)}<div><div class="aw-temp">${temp(c.temp)} <span class="aw-feels">${esc(t('feels'))} ${temp(c.feels)}</span></div><div class="aw-cond">${esc(cond(c.condition))}</div>
      <div class="aw-mini">${c.feelsSource === 'calculated' ? `${esc(t('feels'))}: ${esc(t('feelsCalc'))} · ` : ''}${esc(t('hiLo'))} ${temp(today.max)} / ${temp(today.min)}</div></div></div>
      <p style="margin:8px 0 0"><span class="aw-tag">${esc(t('model'))}</span></p>
      <div class="aw-grid">${cell('humidity', pct(c.humidity))}${cell('pressure', press(c.pressure))}${cell('wind', arrow(c.dir) + esc(wind(c.wind)) + ' ' + esc(compass(c.dir)))}
      ${cell('gusts', esc(wind(c.gust)))}${cell('visibility', c.visibility === null || c.visibility === undefined ? '—' : esc(dist(c.visibility)), c.visibility === null || c.visibility === undefined ? t('notProvided') : '')}
      ${cell('uv', c.uv === null || c.uv === undefined ? '—' : esc(Math.round(c.uv * 10) / 10), c.uvKind === 'clear-sky' ? t('uvClear') : '')}${cell('cloud', pct(c.cloud))}
      ${cell('rainChance', pct(today.pop))}${cell('precip', esc(mm(today.precip)), t('today'))}${sun}</div>
      ${f.timezoneSource === 'longitude-estimate' ? `<p class="aw-mini">${esc(t('timeEst'))}</p>` : ''}</div>${obsHtml}`;
    $('awStar').onclick = () => toggleSave(d.place);
  }

  function renderHourly() {
    const f = S.data?.forecast; if (!f) return;
    const hs = f.hourly.filter((h) => Date.parse(h.time) >= Date.now() - 3600e3).slice(0, 48);
    if (!hs.length) { $('awHourly').innerHTML = ''; return; }
    const W = 54, w = hs.length * W, H = 200, top = 76, span = 44;
    const vals = hs.map((h) => (h.temp === null ? null : imperial() ? h.temp * 9 / 5 + 32 : h.temp)).filter((v) => v !== null);
    const mx = Math.max(...vals), mn = Math.min(...vals), y = (v) => top + ((mx - v) / ((mx - mn) || 1)) * span;
    const pts = hs.map((h, i) => h.temp === null ? null : [i * W + W / 2, y(imperial() ? h.temp * 9 / 5 + 32 : h.temp)]);
    const line = pts.filter(Boolean).map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const bars = hs.map((h, i) => h.pop === null ? '' : `<rect x="${i * W + 13}" y="${178 - h.pop * 0.28}" width="${W - 26}" height="${h.pop * 0.28}" rx="3" fill="#4a90e2" opacity=".55"/>`).join('');
    const labels = hs.map((h, i) => `<text x="${i * W + W / 2}" y="16" text-anchor="middle">${i === 0 ? esc(t('now')) : esc(hourLbl(h.time))}</text>
      ${icon(h.condition, h.isDay, 36, `x="${i * W + 9}" y="20"`)}
      ${pts[i] ? `<text class="t" x="${pts[i][0]}" y="${pts[i][1] - 9}" text-anchor="middle">${temp(h.temp)}</text>` : ''}
      <text x="${i * W + W / 2}" y="194" text-anchor="middle">${h.pop === null ? '' : Math.round(h.pop) + '%'}</text>
      <text x="${i * W + W / 2}" y="142" text-anchor="middle">${h.wind === null ? '' : Math.round(windV(h.wind))}</text>`).join('');
    $('awHourly').innerHTML = `<div class="aw-card"><h3 class="aw-h3">⏱️ ${esc(t('hourly'))}<span class="aw-mini">${esc(t('rainChance'))} · ${esc(t('wind'))} ${esc(windU())}</span></h3>
      <div class="aw-scroll"><svg class="aw-chart" width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" role="img" aria-label="${esc(t('hourly'))}">${bars}<path d="${line}" fill="none" stroke="#f0804a" stroke-width="2.5" stroke-linejoin="round"/>${labels}</svg></div></div>`;
  }

  function renderDaily(highlight) {
    const f = S.data?.forecast; if (!f) return;
    const days = f.daily.slice(0, 14);
    const mx = Math.max(...days.map((d) => d.max ?? -99)), mn = Math.min(...days.map((d) => d.min ?? 99)), span = (mx - mn) || 1;
    const todayLocal = new Intl.DateTimeFormat('en-CA', { timeZone: tz() || 'UTC' }).format(new Date());
    $('awDaily').innerHTML = `<div class="aw-card"><h3 class="aw-h3">📅 ${esc(t('daily', { n: days.length }))}<span class="aw-mini">${esc(f.provider.name)}</span></h3><div class="aw-days">${days.map((d) => {
      const l = ((d.min - mn) / span) * 100, r = ((d.max - mn) / span) * 100;
      return `<div class="aw-day${d.date === highlight ? ' hl' : ''}"><span class="nm">${d.date === todayLocal ? esc(t('today')) : esc(dayLbl(d.date))}</span>${icon(d.condition, true, 36)}
        <div><div class="aw-rl"><span>${temp(d.min)}</span><span class="aw-mini">${esc(cond(d.condition))}${d.partial ? ' · ' + esc(t(d.date === todayLocal ? 'restOfDay' : 'partial')) : ''}</span><span>${temp(d.max)}</span></div><div class="aw-range"><i style="inset-inline-start:${l}%;width:${Math.max(4, r - l)}%"></i></div></div>
        <span class="pp">${d.pop === null ? '' : '💧' + Math.round(d.pop) + '%'}<br><span class="aw-mini">${d.precip ? esc(mm(d.precip)) : ''}</span></span></div>`;
    }).join('')}</div></div>`;
  }

  function renderAlerts() {
    const a = S.data?.alerts, box = $('awAlerts'); if (!box) return;
    if (!a) { box.innerHTML = ''; return; }
    if (a.error) { box.innerHTML = `<div class="aw-card"><h3 class="aw-h3">⚠️ ${esc(t('alerts'))}</h3><p class="aw-mini">${esc(t('alertsFailed', { s: 'Aiva alerts' }))}</p></div>`; return; }
    /* matched: true = the authority's area covers this place; null = not confirmed either way; false = outside. */
    const local = a.alerts.filter((x) => x.matched === true), unsure = a.alerts.filter((x) => x.matched === null || x.matched === undefined),
      other = [...unsure, ...a.alerts.filter((x) => x.matched === false)];
    const one = (x) => `<div class="aw-alert ${esc(x.severity)} ${esc(x.colour || '')}"><b>${esc(x.headline)}</b><span class="aw-mini">${esc(x.area)}${x.onset ? ' · ' + esc(t('from')) + ' ' + esc(fmt(x.onset, { weekday: 'short', hour: '2-digit', minute: '2-digit' })) : ''}${x.expires ? ' · ' + esc(t('until')) + ' ' + esc(fmt(x.expires, { weekday: 'short', hour: '2-digit', minute: '2-digit' })) : ''}${x.distanceKm ? ' · ' + esc(dist(x.distanceKm)) : ''}</span>
      ${x.description || x.instruction ? `<details><summary>${esc(x.event || '')}</summary>${esc(x.description)}${x.instruction ? '\n\n' + esc(x.instruction) : ''}</details>` : ''}
      <div class="aw-mini">${esc(x.source)}${x.sender ? ' · ' + esc(x.sender) : ''}${x.link ? ` · <a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${esc(t('official'))} ↗</a>` : ''}</div></div>`;
    let status = '';
    if (!local.length) status = a.coverage === 'failed' ? t('alertsFailed', { s: a.authority }) : unsure.length ? t('alertsUnsure', { n: unsure.length, s: a.authority || 'GDACS' })
      : a.coverage === 'national' ? t('noAlerts', { s: a.authority }) : t('alertsGlobal');
    box.innerHTML = `<div class="aw-card"><h3 class="aw-h3">⚠️ ${esc(t('alerts'))}<span class="aw-mini">${esc(t('updated', { t: hm(a.fetched, null) }))}</span></h3>${local.map(one).join('')}
      ${status ? `<p class="aw-mini" style="margin:0">${esc(status)}</p>` : ''}${other.length ? `<details class="aw-mini"${!local.length && unsure.length ? ' open' : ''}><summary>${esc(t('alertsOther', { s: a.authority || 'GDACS' }))} (${other.length})</summary>${other.map(one).join('')}</details>` : ''}</div>`;
  }

  function renderAir() {
    const q = S.data?.air, box = $('awAir'); if (!box) return;
    if (!q) { box.innerHTML = ''; return; }
    if (!q.available) { box.innerHTML = `<div class="aw-card"><h3 class="aw-h3">🌫️ ${esc(t('air'))}</h3><p class="aw-mini" style="margin:0">${esc(t('airNone'))}</p></div>`; return; }
    const band = (v) => v === null ? ['—', '#999'] : v <= 20 ? ['Good', '#2e9e5b'] : v <= 40 ? ['Fair', '#8bc34a'] : v <= 60 ? ['Moderate', '#f0b400'] : v <= 80 ? ['Poor', '#f0804a'] : v <= 100 ? ['Very poor', '#d93025'] : ['Extremely poor', '#7e0023'];
    const [lbl, col] = band(q.europeanAqi);
    const cell = (k, v, u) => `<div class="aw-cell"><small>${k}</small><b>${v === null ? '—' : Math.round(v)}</b> <span class="aw-mini">${u}</span></div>`;
    box.innerHTML = `<div class="aw-card"><h3 class="aw-h3">🌫️ ${esc(t('air'))}<span class="aw-mini">${esc(hm(q.time))}</span></h3>
      <div style="display:flex;gap:12px;align-items:center"><b style="font-size:30px;color:${col}">${q.europeanAqi === null ? '—' : Math.round(q.europeanAqi)}</b><div><b>${lbl}</b><div class="aw-mini">European AQI · US AQI ${q.usAqi === null ? '—' : Math.round(q.usAqi)}</div></div></div>
      <div class="aw-grid">${cell('PM2.5', q.pm25, 'µg/m³')}${cell('PM10', q.pm10, 'µg/m³')}${cell('NO₂', q.no2, 'µg/m³')}${cell('O₃', q.o3, 'µg/m³')}${cell('SO₂', q.so2, 'µg/m³')}</div>
      <p class="aw-mini">${esc(q.source.name)} · ${esc(t('model').split('—')[0].trim())}</p></div>`;
  }

  async function renderCompare() {
    const box = $('awCompare'); if (!box) return;
    if (!S.saved.length) { box.innerHTML = `<h3 class="aw-h3">⭐ ${esc(t('compare'))}</h3><p class="aw-mini" style="margin:0">${esc(t('compareEmpty'))}</p>`; return; }
    box.innerHTML = `<h3 class="aw-h3">⭐ ${esc(t('compare'))}</h3><div class="aw-scroll"><table class="aw-table"><thead><tr><th>${esc(t('place'))}</th><th>${esc(t('now'))}</th><th>${esc(t('feels'))}</th><th>${esc(t('hiLo'))}</th><th>${esc(t('rainChance'))}</th><th>${esc(t('wind'))}</th><th></th></tr></thead>
      <tbody>${S.saved.map((p, i) => `<tr data-i="${i}"><td><button type="button" class="aw-btn" data-open="${i}" style="min-height:36px;padding:6px 10px">${esc(p.name)}</button><div class="aw-mini">${esc(p.country)}</div></td><td colspan="5"><div class="aw-sk"></div></td><td><button type="button" class="aw-star" data-rm="${i}" aria-label="${esc(t('remove'))}">★</button></td></tr>`).join('')}</tbody></table></div>`;
    box.onclick = (e) => {
      const o = e.target.closest('[data-open]'), r = e.target.closest('[data-rm]');
      if (o) { const p = S.saved[Number(o.dataset.open)]; load(p); MAP.focus(p, 8); root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      if (r) toggleSave(S.saved[Number(r.dataset.rm)]);
    };
    const rows = [...box.querySelectorAll('tbody tr')];
    const work = S.saved.map((p, i) => async () => {
      const tr = rows[i]; if (!tr) return;
      try {
        const f = await api('forecast', fcParams(p), 300e3), c = f.current, d0 = f.daily[0] || {};
        tr.innerHTML = tr.children[0].outerHTML + `<td><span style="display:inline-flex;align-items:center;gap:4px">${icon(c.condition, c.isDay, 30)}<b>${temp(c.temp)}</b></span></td><td>${temp(c.feels)}</td><td>${temp(d0.max)} / ${temp(d0.min)}</td><td>${pct(d0.pop)}</td><td>${esc(wind(c.wind))}</td>` + tr.lastElementChild.outerHTML;
      } catch (e) { tr.children[1].innerHTML = `<span class="aw-mini">${esc(e.message)}</span>`; }
    });
    for (let i = 0; i < work.length; i += 4) await Promise.all(work.slice(i, i + 4).map((f) => f()));
  }

  function renderSources() {
    const f = S.data?.forecast, box = $('awSources'); if (!f || !box) return;
    const tried = (f.attempts || []).filter((a) => !a.ok && a.reason !== 'not configured');
    box.innerHTML = `<p>${esc(t('provider', { p: f.provider.name }))} (${esc(f.provider.licence)})${f.modelUpdated ? ' · ' + esc(t('modelRun', { t: hm(f.modelUpdated, null) })) : ''} · ${esc(t('updated', { t: hm(f.fetched, null) }))} · ${esc(t('autoRefresh'))}.
      ${tried.length ? ' ' + esc(tried.map((a) => `${a.provider} unavailable`).join(', ')) + '.' : ''}</p><p>${esc(t('sources'))}: ${esc(f.attribution || '')}</p>`;
  }

  /* ---------- Interactive map (dependency-free slippy map) ---------- */
  const MAP = (() => {
    const M = { el: null, z: 3, cx: 0, cy: 0, w: 0, h: 0, layers: null, active: store.get('aiva-weather-layers', ['satellite']), stormsOn: true, stations: null, grid: null, storms: null,
      gridHour: 0, imgs: new Map(), pinP: null, raf: 0, reqSeq: 0 };
    const TS = 256, W = (z) => TS * 2 ** z;
    const lon2x = (lon, z) => ((lon + 180) / 360) * W(z);
    const lat2y = (lat, z) => { const s = Math.sin((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * W(z); };
    const x2lon = (x, z) => (x / W(z)) * 360 - 180;
    const y2lat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / W(z)))) * 180) / Math.PI;
    const view = () => { const x0 = M.cx - M.w / 2, y0 = M.cy - M.h / 2; return { x0, y0, s: y2lat(y0 + M.h, M.z), n: y2lat(y0, M.z), w: x2lon(x0, M.z), e: x2lon(x0 + M.w, M.z) }; };
    const scr = (lat, lon) => { const v = view(); let x = lon2x(lon, M.z) - v.x0; const ww = W(M.z); while (x < -ww / 2) x += ww; while (x > M.w + ww / 2) x -= ww; return [x, lat2y(lat, M.z) - v.y0]; };
    const DATA_LAYERS = { 'st-temp': { label: '🌡️ ' + 'Temperature', kind: 'stations', field: 'temp' }, 'st-wind': { label: '💨 Wind', kind: 'stations', field: 'wind' },
      'g-temperature': { label: '🌡️ Temperature', kind: 'grid', g: 'temperature' }, 'g-precipitation': { label: '🌧️ Rain', kind: 'grid', g: 'precipitation' },
      'g-snowfall': { label: '❄️ Snow', kind: 'grid', g: 'snowfall' }, 'g-cloud': { label: '☁️ Cloud', kind: 'grid', g: 'cloud' }, 'g-wind': { label: '💨 Wind', kind: 'grid', g: 'wind' } };
    const tempCol = (c) => { const stops = [[-30, [80, 0, 160]], [-15, [40, 80, 220]], [0, [90, 170, 255]], [10, [120, 210, 140]], [20, [250, 210, 80]], [30, [245, 120, 50]], [40, [200, 30, 30]]];
      for (let i = 1; i < stops.length; i++) if (c <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i], f = Math.max(0, (c - a) / (b - a)); return ca.map((v, k) => Math.round(v + (cb[k] - v) * f)); }
      return stops.at(-1)[1]; };
    const scale = { temperature: (v) => tempCol(v), precipitation: (v) => v < 0.1 ? null : v < 1 ? [120, 190, 255] : v < 4 ? [40, 120, 240] : v < 10 ? [130, 60, 220] : [220, 40, 160],
      snowfall: (v) => v < 0.05 ? null : v < 0.5 ? [200, 230, 255] : v < 2 ? [140, 190, 250] : [90, 120, 230], cloud: (v) => [255, 255, 255, v / 100],
      wind: (v) => v < 10 ? [150, 220, 200] : v < 30 ? [120, 200, 120] : v < 50 ? [250, 200, 60] : v < 75 ? [245, 120, 50] : [200, 30, 120] };

    function mount(el, chips, legend, note) {
      M.el = el; M.chips = chips; M.legend = legend; M.note = note;
      el.innerHTML = `<div class="base"></div><div class="ovl"></div><canvas></canvas><div class="mks"></div><div class="aw-zoom"><button type="button" data-z="1" aria-label="Zoom in">+</button><button type="button" data-z="-1" aria-label="Zoom out">−</button></div><div class="aw-attr"></div><div class="aw-pop" hidden></div>`;
      M.base = el.querySelector('.base'); M.ovl = el.querySelector('.ovl'); M.cv = el.querySelector('canvas'); M.mks = el.querySelector('.mks'); M.pop = el.querySelector('.aw-pop');
      el.querySelector('.aw-zoom').onclick = (e) => { const b = e.target.closest('[data-z]'); if (b) zoomAt(M.w / 2, M.h / 2, Number(b.dataset.z)); };
      const start = S.place || { lat: 30, lon: 20 };
      M.z = S.place ? 6 : 2; M.cx = lon2x(start.lon, M.z); M.cy = lat2y(start.lat, M.z);
      gestures(); size();
      window.addEventListener('resize', () => { size(); draw(); });
      api('layers', {}, 300e3).then((d) => { M.layers = d; buildChips(); draw(); }).catch((e) => { note.textContent = e.message; });
      loadStorms();
      new IntersectionObserver((en) => { if (en.some((x) => x.isIntersecting)) { size(); draw(); } }).observe(el);
    }
    function size() { const r = M.el.getBoundingClientRect(); M.w = Math.max(1, r.width); M.h = Math.max(1, r.height); M.cv.width = M.w; M.cv.height = M.h; }
    function buildChips() {
      const L = M.layers, on = (id) => M.active.includes(id);
      const btn = (id, label, dis) => `<button type="button" class="aw-chip" data-l="${id}" aria-pressed="${on(id)}"${dis ? ' disabled' : ''}>${esc(label)}</button>`;
      M.chips.innerHTML = L.layers.map((l) => btn(l.id, { satellite: '🛰️ ', truecolor: '🌍 ', 'precip-sat': '🌧️ ', 'radar-us': '📡 ' }[l.id] + l.label)).join('')
        + btn('st-temp', '🌡️ ' + t('observed') + ' °') + btn('st-wind', '💨 ' + t('observed') + ' ' + t('wind'))
        + `<span class="aw-mini" style="align-self:center">${esc(t('modelMaps'))}:</span>` + ['temperature', 'precipitation', 'snowfall', 'cloud', 'wind'].map((g) => btn('g-' + g, DATA_LAYERS['g-' + g].label, !L.grid.available)).join('')
        + `<button type="button" class="aw-chip" data-storms="1" aria-pressed="${M.stormsOn}">🌀 ${esc(t('storms'))}</button>`;
      M.chips.onclick = (e) => {
        const b = e.target.closest('button'); if (!b || b.disabled) return;
        if (b.dataset.storms) { M.stormsOn = !M.stormsOn; b.setAttribute('aria-pressed', M.stormsOn); drawMarkers(); return; }
        const id = b.dataset.l, data = DATA_LAYERS[id], wasOn = M.active.includes(id);
        if (data) M.active = M.active.filter((x) => !DATA_LAYERS[x]);
        else if (['satellite', 'truecolor'].includes(id)) M.active = M.active.filter((x) => !['satellite', 'truecolor'].includes(x));
        M.active = wasOn ? M.active.filter((x) => x !== id) : [...M.active, id];
        store.set('aiva-weather-layers', M.active); buildChips(); M.imgs.forEach((im) => im.remove()); M.imgs.clear(); draw(); loadData();
      };
      if (!L.grid.available) M.note.textContent = t('modelNeedsKey');
      legend(); loadData();
    }
    function legend() {
      const L = M.layers; if (!L) return;
      const parts = [];
      for (const id of M.active) {
        const l = L.layers.find((x) => x.id === id);
        if (l) parts.push(`<span><b>${esc(l.label)}</b> · ${esc(fmt(l.time.length > 10 ? l.time : l.time + 'T12:00:00Z', l.time.length > 10 ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }, null))}${l.note ? ' · ' + esc(l.note) : ''}</span>`);
        const d = DATA_LAYERS[id];
        if (d && (d.field === 'temp' || d.g === 'temperature')) parts.push(`<i style="background:linear-gradient(90deg,rgb(80,0,160),rgb(40,80,220),rgb(90,170,255),rgb(120,210,140),rgb(250,210,80),rgb(245,120,50),rgb(200,30,30))"></i><span>${temp(-30)} … ${temp(40)}</span>`);
        if (d?.kind === 'stations') parts.push(`<span class="aw-tag obs">● ${esc(t('observed'))}</span>${M.stationsMsg ? `<span>${esc(M.stationsMsg)}</span>` : M.stations ? `<span>${M.stations.length} ${esc(t('stations'))} · aviationweather.gov</span>` : ''}`);
        if (d?.kind === 'grid') parts.push(`<span class="aw-tag">${esc(t('model').split('—')[0].trim())}</span><label>${esc(t('hour'))} <input type="range" min="0" max="48" step="3" value="${M.gridHour}" id="awGridHour"></label><span id="awGridTime">${M.grid?.time ? esc(fmt(M.grid.time, { weekday: 'short', hour: '2-digit', minute: '2-digit' }, null)) : ''}</span>`);
      }
      M.legend.innerHTML = parts.join(' ');
      const r = $('awGridHour'); if (r) r.onchange = () => { M.gridHour = Number(r.value); loadData(); };
      const attrib = [L.base.attribution, ...L.layers.filter((l) => M.active.includes(l.id)).map((l) => l.attribution)];
      if (M.active.some((x) => DATA_LAYERS[x]?.kind === 'stations')) attrib.push('NOAA aviationweather.gov');
      if (M.active.some((x) => DATA_LAYERS[x]?.kind === 'grid')) attrib.push('Open-Meteo');
      if (M.stormsOn) attrib.push('NOAA NHC · GDACS');
      M.el.querySelector('.aw-attr').innerHTML = esc(attrib.join(' · '));
    }
    /* Tiles for one URL template; overzooms past maxNative by scaling native tiles. */
    function tiles(container, key, tpl, maxNative, boxes, opacity, used) {
      const z = Math.min(M.z, maxNative), k = 2 ** (M.z - z), size = TS * k, v = view(), n = 2 ** z;
      const x0 = Math.floor(v.x0 / size), x1 = Math.floor((v.x0 + M.w) / size), y0 = Math.max(0, Math.floor(v.y0 / size)), y1 = Math.min(n - 1, Math.floor((v.y0 + M.h) / size));
      for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) {
        const wx = ((tx % n) + n) % n;
        if (boxes) {
          const w = x2lon(wx * size, M.z), e = x2lon((wx + 1) * size, M.z), nn = y2lat(ty * size, M.z), s = y2lat((ty + 1) * size, M.z);
          if (!boxes.some((b) => !(e <= b[1] || w >= b[3] || nn <= b[0] || s >= b[2]))) continue;
        }
        const id = `${key}|${z}|${tx}|${ty}`; used.add(id);
        let im = M.imgs.get(id);
        if (!im) {
          im = new Image(); im.decoding = 'async'; im.alt = ''; im.referrerPolicy = 'strict-origin-when-cross-origin';
          im.onerror = () => { im.style.visibility = 'hidden'; };
          im.src = tpl.replace('{z}', z).replace('{x}', wx).replace('{y}', ty);
          if (opacity < 1) im.style.opacity = opacity;
          container.appendChild(im); M.imgs.set(id, im);
        }
        im.style.width = im.style.height = size + 'px';
        im.style.transform = `translate(${Math.round(tx * size - v.x0)}px,${Math.round(ty * size - v.y0)}px)`;
      }
    }
    function draw() {
      cancelAnimationFrame(M.raf);
      M.raf = requestAnimationFrame(() => {
        if (!M.el || !M.w) return;
        const used = new Set();
        const L = M.layers;
        tiles(M.base, 'base', L ? L.base.url : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', 18, null, 1, used);
        if (L) for (const l of L.layers) if (M.active.includes(l.id)) l.parts.forEach((p, i) => tiles(M.ovl, l.id + i, p.url, l.maxNative, p.boxes || null, l.opacity, used));
        for (const [id, im] of M.imgs) if (!used.has(id)) { im.remove(); M.imgs.delete(id); }
        drawCanvas(); drawMarkers();
        if (!L) M.el.querySelector('.aw-attr').textContent = '© OpenStreetMap contributors';
      });
    }
    function drawCanvas() {
      const ctx = M.cv.getContext('2d'); ctx.clearRect(0, 0, M.w, M.h);
      const g = M.grid; if (!g?.available || !M.active.some((x) => DATA_LAYERS[x]?.kind === 'grid')) return;
      const n = g.n, [s, w, nn, e] = g.box, off = document.createElement('canvas'); off.width = n; off.height = n;
      const o = off.getContext('2d'), img = o.createImageData(n, n), fn = scale[g.kind];
      for (const p of g.points) {
        const i = Math.floor(((nn - p.lat) / (nn - s)) * n), j = Math.floor(((p.lon - w) / (e - w)) * n);
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const c = fn(p.value); if (!c) continue;
        const k = (i * n + j) * 4; img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = Math.round(255 * (c[3] ?? 0.55));
      }
      o.putImageData(img, 0, 0);
      const [x1, y1] = scr(nn, w), [x2, y2] = scr(s, e);
      ctx.imageSmoothingEnabled = true; ctx.drawImage(off, x1, y1, x2 - x1, y2 - y1);
      ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#10182b';
      for (const p of g.points) {
        const [x, y] = scr(p.lat, p.lon);
        const label = g.kind === 'temperature' ? temp(p.value) : g.kind === 'wind' ? String(Math.round(windV(p.value))) : g.kind === 'cloud' ? Math.round(p.value) + '%' : p.value >= 0.1 ? mm(p.value) : '';
        if (label) ctx.fillText(label, x, y);
        if (g.kind === 'wind' && p.dir !== undefined && p.dir !== null) { ctx.save(); ctx.translate(x, y + 10); ctx.rotate(((p.dir + 180) * Math.PI) / 180); ctx.fillText('↑', 0, 0); ctx.restore(); }
      }
    }
    function drawMarkers() {
      const html = [];
      const st = M.active.find((x) => DATA_LAYERS[x]?.kind === 'stations');
      if (st && M.stations) {
        const f = DATA_LAYERS[st].field;
        for (const o of M.stations) {
          const [x, y] = scr(o.lat, o.lon); if (x < -20 || y < -20 || x > M.w + 20 || y > M.h + 20) continue;
          const v = f === 'temp' ? temp(o.temp) : `${typeof o.dir === 'number' ? `<span style="display:inline-block;transform:rotate(${o.dir + 180}deg)">↑</span>` : ''}${o.wind === null ? '—' : Math.round(windV(o.wind))}`;
          const bg = f === 'temp' && o.temp !== null ? `rgb(${tempCol(o.temp).join(',')})` : '#fff';
          html.push(`<span class="aw-mk" style="left:${x}px;top:${y}px;background:${bg}" data-st="${esc(o.station)}">${v}</span>`);
        }
      }
      if (M.stormsOn && M.storms) for (const s of M.storms) { const [x, y] = scr(s.lat, s.lon); html.push(`<span class="aw-storm" style="left:${x}px;top:${y}px" data-storm="${esc(s.id)}" title="${esc(s.name)}">🌀</span>`); }
      for (const p of S.saved) { const [x, y] = scr(p.lat, p.lon); html.push(`<span class="aw-pin" style="left:${x}px;top:${y}px;font-size:16px">⭐</span>`); }
      if (M.pinP) { const [x, y] = scr(M.pinP.lat, M.pinP.lon); html.push(`<span class="aw-pin" style="left:${x}px;top:${y}px">📍</span>`); }
      M.mks.innerHTML = html.join('');
    }
    let dataTm = null;
    function loadData() {
      clearTimeout(dataTm);
      dataTm = setTimeout(async () => {
        const my = ++M.reqSeq, v = view(), box = [Math.max(-85, v.s), Math.max(-180, v.w), Math.min(85, v.n), Math.min(180, v.e)].map((x) => Math.round(x * 100) / 100);
        const st = M.active.find((x) => DATA_LAYERS[x]?.kind === 'stations'), gr = M.active.find((x) => DATA_LAYERS[x]?.kind === 'grid');
        M.stationsMsg = '';
        if (st) {
          if ((box[2] - box[0]) * (box[3] - box[1]) > 3600) { M.stations = null; M.stationsMsg = t('zoomIn'); }
          else try { const d = await api('stations', { bbox: box.join(',') }, 300e3); if (my === M.reqSeq) M.stations = d.stations; } catch (e) { M.stationsMsg = e.message; }
        } else M.stations = null;
        if (gr && M.layers?.grid.available) {
          try { const d = await api('grid', { bbox: box.join(','), kind: DATA_LAYERS[gr].g, hour: M.gridHour }, 900e3); if (my === M.reqSeq) M.grid = { ...d, box: Array.isArray(d.box) && d.box.length === 4 ? d.box : box }; } catch (e) { M.grid = null; M.note.textContent = e.message; }
        } else M.grid = null;
        if (my === M.reqSeq) { legend(); drawCanvas(); drawMarkers(); }
      }, 450);
    }
    async function loadStorms() { try { const d = await api('storms', {}, 600e3); M.storms = d.storms; drawMarkers(); } catch {} }
    function zoomAt(px, py, dz) {
      const nz = Math.max(2, Math.min(12, M.z + dz)); if (nz === M.z) return;
      const f = 2 ** (nz - M.z), wx = M.cx - M.w / 2 + px, wy = M.cy - M.h / 2 + py;
      M.cx = wx * f - px + M.w / 2; M.cy = wy * f - py + M.h / 2; M.z = nz; clamp(); draw(); loadData();
    }
    function clamp() { const ww = W(M.z); M.cy = Math.max(M.h / 2 - 40, Math.min(ww - M.h / 2 + 40, M.cy)); M.cx = ((M.cx % ww) + ww) % ww; }
    function gestures() {
      const el = M.el, pts = new Map(); let moved = 0, pinch0 = null;
      el.addEventListener('pointerdown', (e) => { if (e.target.closest('.aw-zoom,.aw-pop,.aw-attr')) return; el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; el.classList.add('drag');
        if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
      el.addEventListener('pointermove', (e) => {
        if (!pts.has(e.pointerId)) return;
        const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
        if (pts.size === 1) { M.cx -= e.clientX - prev[0]; M.cy -= e.clientY - prev[1]; moved += Math.abs(e.clientX - prev[0]) + Math.abs(e.clientY - prev[1]); clamp(); draw(); }
        else if (pts.size === 2 && pinch0) {
          const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = el.getBoundingClientRect();
          if (d / pinch0 > 1.6 || d / pinch0 < 0.62) { zoomAt((a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top, d > pinch0 ? 1 : -1); pinch0 = d; }
          moved = 99;
        }
      });
      const up = (e) => {
        if (!pts.has(e.pointerId)) return;
        pts.delete(e.pointerId); el.classList.remove('drag'); if (pts.size < 2) pinch0 = null;
        if (moved > 6) { loadData(); return; }
        const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        const target = document.elementFromPoint(e.clientX, e.clientY);
        const stm = target?.closest?.('[data-storm]'), sta = target?.closest?.('[data-st]');
        if (stm) return showStorm(stm.dataset.storm);
        if (sta) return showStation(sta.dataset.st);
        M.pop.hidden = true;
        const lat = Math.round(y2lat(M.cy - M.h / 2 + y, M.z) * 1000) / 1000, lon = Math.round(x2lon((((M.cx - M.w / 2 + x) % W(M.z)) + W(M.z)) % W(M.z), M.z) * 1000) / 1000;
        pickPoint(lat, lon);
      };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); el.classList.remove('drag'); });
      el.addEventListener('wheel', (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1 : -1); }, { passive: false });
      el.addEventListener('dblclick', (e) => { const r = el.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, 1); });
    }
    async function pickPoint(lat, lon) {
      let p = { name: `${lat.toFixed(2)}, ${lon.toFixed(2)}`, lat, lon, cc: '' };
      try { const r = await api('place', { lat, lon }, 864e5); p = { ...r, lat, lon }; } catch {}
      load(p);
    }
    function showStorm(id) {
      const s = (M.storms || []).find((x) => x.id === id); if (!s) return;
      M.pop.innerHTML = `<b>🌀 ${esc(s.name)}</b><br>${esc(s.classification || '')}${s.windKt ? ` · ${esc(wind(s.windKt * 1.852))}` : ''}${s.pressure ? ` · ${esc(press(s.pressure))}` : ''}${s.alertLevel ? ` · GDACS ${esc(s.alertLevel)}` : ''}<br>
        <span style="color:#556">${esc(s.source)}${s.updated ? ' · ' + esc(String(s.updated)) : ''}</span><br><a href="${esc(s.link)}" target="_blank" rel="noopener noreferrer">${esc(t('official'))} ↗</a>`;
      M.pop.hidden = false;
    }
    function showStation(id) {
      const o = (M.stations || []).find((x) => x.station === id); if (!o) return;
      M.pop.innerHTML = `<b>${esc(o.name)} (${esc(o.station)})</b><br>${temp(o.temp)} · ${esc(t('wind'))} ${esc(wind(o.wind))}${o.gust ? ` · ${esc(t('gusts'))} ${esc(wind(o.gust))}` : ''} · ${esc(t('humidity'))} ${pct(o.humidity)}<br><span style="color:#556">${esc(t('observed'))} ${esc(hm(o.time, null))} · ${esc(ago(o.time))}</span>`;
      M.pop.hidden = false;
    }
    return {
      mount,
      focus(p, z = 8) { if (!M.el) return; M.z = z; M.cx = lon2x(p.lon, z); M.cy = lat2y(p.lat, z); M.pinP = p; clamp(); draw(); loadData(); },
      pin(p) { M.pinP = p; if (M.el) drawMarkers(); },
      redrawData() { if (M.el) { legend(); drawCanvas(); drawMarkers(); } }
    };
  })();

  /* ---------- Dashboard card (app home) ---------- */
  /* Asks for the device location only after an explicit tap, then makes it the home location. */
  function dashLocate(card) {
    const note = card.querySelector('[data-aw-dash-note]');
    if (!navigator.geolocation) { if (note) note.textContent = t('locNone'); return; }
    if (note) note.textContent = t('locating');
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const lat = Math.round(pos.coords.latitude * 1000) / 1000, lon = Math.round(pos.coords.longitude * 1000) / 1000;
      let q = { name: `${lat}, ${lon}`, lat, lon, cc: '', mine: true };
      try { q = { ...(await api('place', { lat, lon }, 864e5)), lat, lon, mine: true }; } catch {}
      try { q.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {}
      store.set('aiva-weather-home', q); renderDash(q);
    }, (err) => { if (note) note.textContent = err.code === 1 ? t('locDenied') : t('locNone'); }, { timeout: 15000, maximumAge: 600000 });
  }
  let dashSeq = 0;
  async function renderDash(pIn) {
    const home = $('home'); if (!home || $('weather')?.contains(home)) return;
    let card = $('awDash');
    if (!card) {
      card = document.createElement('div'); card.id = 'awDash'; card.className = 'aw';
      const anchor = home.querySelector('.section-head'); home.insertBefore(card, anchor || null);
    }
    applyTheme(card); applyLang(card);
    const homeLoc = store.get('aiva-weather-home', null);
    const p = pIn || homeLoc || store.get('aiva-weather-place', null) || UK_DEFAULT;
    /* No home location yet: the card still shows a forecast (UK by default) and keeps the local-weather button. */
    const locBtn = pIn || homeLoc ? '' : `<button type="button" class="aw-btn gold" data-aw-dash-geo>📍 ${esc(t('show'))}</button>`;
    const my = ++dashSeq;
    card.innerHTML = `<div class="aw-card"><div class="aw-sk" style="width:50%"></div><div class="aw-sk"></div></div>`;
    try {
      const f = await api('forecast', fcParams(p), 300e3), c = f.current, d0 = f.daily[0] || {};
      if (my !== dashSeq) return;
      const zone = f.timezone;
      card.innerHTML = `<div class="aw-card aw-dash">${icon(c.condition, c.isDay, 64)}<div><div class="aw-temp">${temp(c.temp)} <span class="aw-feels">${esc(t('feels'))} ${temp(c.feels)}</span></div></div>
        <div style="flex:1;min-width:150px"><b>📍 ${esc(placeName(p))}</b><div>${esc(cond(c.condition))} · ${esc(t('hiLo'))} ${temp(d0.max)} / ${temp(d0.min)}</div>
        <div class="aw-mini">${esc(t('feels'))} ${temp(c.feels)} · ${esc(t('rainChance'))} ${pct(d0.pop)} · ${esc(t('wind'))} ${esc(wind(c.wind))}</div>
        <div class="aw-mini">${esc(f.provider.name)} · ${esc(t('updated', { t: hm(f.fetched, zone) }))}</div><div class="aw-mini" data-aw-dash-note></div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${locBtn}<button type="button" class="aw-btn" data-go="weather" id="awDashOpen">${esc(t('open'))} →</button></div></div>`;
      $('awDashOpen').addEventListener('click', () => { if (root) load(p); });
    } catch (e) {
      if (my !== dashSeq) return;
      card.innerHTML = `<div class="aw-card aw-dash"><span style="font-size:34px">🌦️</span><div style="flex:1"><b>${esc(placeName(p))}</b><p class="aw-mini" style="margin:0">${esc(e.message)}</p><div class="aw-mini" data-aw-dash-note></div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${locBtn}<button type="button" class="aw-btn" data-go="weather">${esc(t('open'))} →</button></div></div>`;
    }
    const geo = card.querySelector('[data-aw-dash-geo]'); if (geo) geo.onclick = () => dashLocate(card);
  }

  /* ---------- Aiva Search: weather at the destination ---------- */
  function hookSearch() {
    const form = $('asForm'); if (!form) return;
    form.addEventListener('submit', () => setTimeout(destination, 50));
  }
  let destSeq = 0;
  async function destination() {
    const raw = ($('asTo')?.value || '').trim(); if (raw.length < 2) return;
    const q = raw.replace(/\([A-Z]{3}\)/g, '').replace(/\s+(airport|all airports)$/i, '').trim();
    let card = $('awDest');
    if (!card) {
      card = document.createElement('div'); card.id = 'awDest'; card.className = 'aw';
      const grid = $('asGrid'); grid?.parentNode?.insertBefore(card, grid.nextSibling);
    }
    applyTheme(card); applyLang(card);
    card.innerHTML = `<div class="aw-card"><h3 class="aw-h3">🌦️ ${esc(t('destination'))}</h3><div class="aw-sk"></div></div>`;
    const my = ++destSeq;
    try {
      /* Same resolver as Aiva Search (/api/travel/place), so airport and city codes such as LON or NYC mean the trip's
         destination, never a different place with a similar name. */
      const r = await fetch('/api/travel/place?q=' + encodeURIComponent(raw), { signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
      const d = await r.json().catch(() => ({}));
      if (my !== destSeq) return;
      if (!r.ok || !Number.isFinite(Number(d.lat)) || !Number.isFinite(Number(d.lon))) { card.innerHTML = ''; return; }
      const p = { name: d.city || q, admin: '', country: '', cc: String(d.countryCode || '').toLowerCase(), lat: Math.round(Number(d.lat) * 1000) / 1000,
        lon: Math.round(Number(d.lon) * 1000) / 1000, label: d.label || '' };
      const f = await api('forecast', fcParams(p), 300e3), c = f.current, depart = $('asDepart')?.value || '';
      if (my !== destSeq) return;
      const days = f.daily.slice(0, 7), inRange = f.daily.some((d) => d.date === depart);
      card.innerHTML = `<div class="aw-card"><h3 class="aw-h3">🌦️ ${esc(t('destination'))}: ${esc(placeName(p))}<span class="aw-mini">${esc(f.provider.name)}</span></h3>
        <div class="aw-dash">${icon(c.condition, c.isDay, 56)}<div class="aw-temp" style="font-size:38px">${temp(c.temp)} <span class="aw-feels">${esc(t('feels'))} ${temp(c.feels)}</span></div><div>${esc(cond(c.condition))}<div class="aw-mini">${esc(t('feels'))} ${temp(c.feels)} · ${esc(t('wind'))} ${esc(wind(c.wind))}</div></div></div>
        <div class="aw-scroll" style="display:flex;gap:8px;margin-top:10px">${(inRange ? f.daily.filter((d) => d.date >= depart).slice(0, 7) : days).map((d) => `<div class="aw-cell" style="min-width:86px;text-align:center${d.date === depart ? ';outline:2px solid var(--aw-accent)' : ''}"><small>${esc(dayLbl(d.date))}</small>${icon(d.condition, true, 34)}<b>${temp(d.max)}</b> <span class="aw-mini">${temp(d.min)}</span><em>${d.pop === null ? '' : '💧' + Math.round(d.pop) + '%'}</em></div>`).join('')}</div>
        ${depart && !inRange ? `<p class="aw-mini">${esc(t('beyond', { n: f.daily.length }))}</p>` : ''}<p class="aw-mini">${esc(t('model'))}</p>
        <button type="button" class="aw-btn" data-go="weather" id="awDestOpen">${esc(t('open'))} →</button></div>`;
      /* Add the destination's administrative areas (same reverse lookup as "My location"), so official warnings that
         name only the region (no boundary published) can still be matched to it. */
      $('awDestOpen').addEventListener('click', async () => {
        if (!root) return;
        let q = p;
        try { const r = await api('place', { lat: p.lat, lon: p.lon }, 864e5); q = { ...p, admin: r.admin || '', country: r.country || '', cc: r.cc || p.cc, regions: [...(r.regions || []), p.name].filter(Boolean) }; } catch {}
        load(q); MAP.focus(q, 8);
      });
    } catch (e) { if (my === destSeq) card.innerHTML = `<div class="aw-card"><h3 class="aw-h3">🌦️ ${esc(t('destination'))}</h3><p class="aw-mini">${esc(e.message)}</p></div>`; }
  }

  /* ---------- Boot ---------- */
  function boot() {
    injectCss();
    const host = $('weather') || document.querySelector('[data-aiva-weather]');
    if (host) {
      mountSection(host);
      const start = () => { if (!S.data && S.place) load(S.place); };
      if (sectionVisible()) start();
      new MutationObserver(() => { if (sectionVisible()) { start(); window.dispatchEvent(new Event('resize')); } }).observe(host, { attributes: true, attributeFilter: ['class'] });
    }
    renderDash();
    hookSearch();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.AivaWeather = { version: '1.0.0', load: (p) => load(p) };
})();
