/* Shared by Aiva Train's two inputs and the station API. No translation service,
   tracking or live availability data here. Only use coordinates to plan journeys. */
import { cities } from './aiva-rail-cities.js';

export function railText(s) {
  return String(s || '').normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f\u064b-\u065f\u0640]/gu, '').replace(/['’ʼ]/gu, '')
    .replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/ı/g, 'i')
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

const more = {
  London: 'Londyn|Londýn|Londoni|Λονδίνο|Лондон|لندن|لەندەن|لۆندۆن|لوندون|伦敦|倫敦|ロンドン|런던|लंदन|לונדון',
  Paris: 'Paryż|Paříž|Pariz|Párizs|Παρίσι|Париж|باريس|پاریس|پاریز|巴黎|パリ|파리|पेरिस|פריז',
  Manchester: 'مانشستر|مانچێستەر|Манчестер|曼彻斯特', Edinburgh: 'Edinburg|إدنبرة',
  Birmingham: 'برمنغهام|بيرمنغهام', 'Newcastle upon Tyne': 'Newcastle', Dublin: 'Baile Átha Cliath',
  Brussels: 'Bruxelles|Brussel|Bruessel|بروكسل|Брюссель|布鲁塞尔', Gent: 'Ghent',
  Amsterdam: 'أمستردام|ئەمستەردام|Амстердам|阿姆斯特丹', Berlin: 'برلين|柏林|Берлин',
  Munich: 'Muenchen|ميونخ|Мюнхен|慕尼黑', Köln: 'Koeln', Düsseldorf: 'Duesseldorf',
  'Frankfurt am Main': 'Frankfurt|Francfort|Fráncfort|Francoforte', Nuremberg: 'Nürnberg|Nuernberg',
  Vienna: 'فيينا|Вена|维也纳', Zürich: 'Zuerich', Luzern: 'Lucerne', Prague: 'Praha|Прага|براغ',
  Warsaw: 'Warszawa|Варшава', Budapest: 'بودابست', Kyiv: 'Київ|Киев', Moscow: 'Москва|موسكو',
  'Saint Petersburg': 'Санкт-Петербург|St Petersburg', Bucharest: 'București', Athens: 'Αθήνα|أثينا',
  Copenhagen: 'København|Koebenhavn', Gothenburg: 'Göteborg|Goeteborg', Helsinki: 'Helsingfors',
  Barcelona: 'برشلونة|Барселона|巴塞罗那', Madrid: 'مدريد|Мадрид|马德里', Sevilla: 'Seville',
  'Donostia / San Sebastián': 'Donostia|San Sebastián', Lisbon: 'لشبونة', Rome: 'روما|ڕۆما|Рим|罗马',
  Milan: 'ميلانو|Милан|米兰', Venice: 'البندقية', Istanbul: 'اسطنبول|إسطنبول|استانبول|ئیستانبوڵ|Стамбул',
  Ankara: 'أنقرة|ئەنقەرە', Baghdad: 'بغداد|بەغدا', Basrah: 'Basra|البصرة|بەسرە',
  Cairo: 'القاهرة|قاهره|قاهیرە', Alexandria: 'الإسكندرية', Marrakesh: 'Marrakech|مراكش',
  Casablanca: 'الدار البيضاء', Rabat: 'الرباط', Tangier: 'Tanger|طنجة', Fes: 'فاس',
  Makkah: 'Mecca|مكة|مكة المكرمة', Madinah: 'Medina|المدينة المنورة', Jeddah: 'جدة', Riyadh: 'الرياض',
  Tehran: 'تهران', Mashhad: 'مشهد', Beijing: '北京', Shanghai: '上海', Guangzhou: '广州|廣州|Canton',
  Shenzhen: '深圳', Hangzhou: '杭州', Chengdu: '成都', 'Hong Kong': '香港', Taipei: '台北|臺北',
  Tokyo: '東京|東京都|طوكيو', Osaka: '大阪', Kyoto: '京都', Hiroshima: '広島', Nagoya: '名古屋',
  Seoul: '서울', Busan: '부산', Bangkok: 'กรุงเทพมหานคร', 'New Delhi': 'नई दिल्ली', Mumbai: 'मुंबई|Bombay',
  'New York City': 'New York|NYC|نيويورك|纽约', Washington: 'Washington DC', Toronto: 'تورونتو'
};

// Mainline access points for well-known city pairs, never boarding instructions.
// Travellers can always override them by selecting a specific station.
const terminals = [
  ['London','St Pancras International',51.5315,-0.126,'St Pancras|Saint Pancras|St Pancras Intl|St Pancras Int|Eurostar'],
  ['London','King’s Cross',51.5309,-0.1233,'Kings Cross|King Cross'],
  ['London','Euston',51.528,-0.133], ['London','Bridge',51.505,-0.086],
  ['London','Paddington',51.517,-0.177], ['London','Victoria',51.495,-0.144],
  ['London','Waterloo',51.503,-0.113], ['London','Liverpool Street',51.518,-0.081],
  ['Paris','Gare du Nord',48.880185,2.355151,'Nord|North Station|Eurostar|Gare de Paris Nord'],
  ['Paris','Gare de Lyon',48.844888,2.37352], ['Paris','Montparnasse',48.841172,2.320514,'Gare Montparnasse'],
  ['Paris','Gare de l’Est',48.876742,2.358424,'Est|Gare de l Est'],
  ['Paris','Saint-Lazare',48.87478,2.32862,'St Lazare|Gare Saint Lazare'],
  ['Paris','Austerlitz',48.842285,2.364891,'Gare d’Austerlitz'],
  ['Brussels','Midi / Zuid',50.8358,4.3361,'Midi|Zuid|South'],
  ['Amsterdam','Centraal',52.37833,4.9,'Central'], ['Lille','Europe',50.639224,3.075796],
  ['Manchester','Piccadilly',53.477,-2.23], ['Edinburgh','Waverley',55.952,-3.189],
  ['Lyon','Part-Dieu',45.760559,4.859355]
];

const countries = {
  GB: 'UK|U K|بريطانيا',
  FR: 'فرنسا|فەرەنسا|Франция|法国|フランス', US: 'USA|United States of America',
  DE: 'ألمانيا', IT: 'إيطاليا', ES: 'إسبانيا', NL: 'Holland', TR: 'Turkey|Türkiye'
};
const regionNames = ['en','es','fr','de','it','nl','pt','ca'].map(lang => {
  try { return new Intl.DisplayNames([lang], { type: 'region' }); } catch { return null; }
});
const regions = new Map();
export function countryName(code) {
  return /^[A-Z]{2}$/.test(code) ? regionNames[0]?.of(code) || code : '';
}
function countryKeys(code) {
  if (!regions.has(code)) {
    regions.set(code, new Set([code, ...(countries[code] || '').split('|'),
      ...regionNames.map(r => r?.of(code))].filter(Boolean).map(railText)));
  }
  return regions.get(code);
}

// Match a home nation only to cities in that nation. In particular,
// Newport, England must stay available to the live geocoder.
const homeNations = [
  ['Scotland|Écosse|Escocia|Schottland|Scozia', 'Aberdeen|Dundee|Edinburgh|Glasgow|Inverness|Stirling'],
  ['Wales|Cymru|Pays de Galles|Gales|Galles', 'Cardiff|Newport|Swansea'],
  ['Northern Ireland|Irlande du Nord|Irlanda del Norte', 'Belfast'],
  ['England|Angleterre|Inglaterra|Inghilterra|انگلستان', 'London|Manchester|Birmingham|Leeds|Liverpool|Sheffield|Bristol|Nottingham|York|Oxford|Cambridge|Brighton|Gravesend|Ashford|Dover|Canterbury|Rochester|Newcastle upon Tyne|Southampton|Leicester|Coventry|Reading|Bournemouth|Bath|Milton Keynes|Exeter|Norwich|Plymouth|Preston|Durham|Portsmouth|Derby|Luton|Peterborough|Lancaster|Doncaster|Chester|Windsor|Winchester|Carlisle|Dartford|Gillingham|Maidstone|Folkestone']
];
const homeNationKeys = new Map();
for (const [nations, names] of homeNations) {
  const keys = new Set(nations.split('|').map(railText));
  if (!keys.has('northern ireland')) { keys.add('great britain'); keys.add('britain'); }
  for (const name of names.split('|')) homeNationKeys.set(name, keys);
}

const cityByName = new Map();
const citiesByAlias = new Map();
const stations = [];
for (const [name, country, lat, lon, ...variants] of cities) {
  const city = { kind: 'city', name, country, lat, lon };
  cityByName.set(name, city);
  const aliases = [name, ...variants, ...(more[name] || '').split('|')].filter(Boolean);
  for (const alias of aliases) {
    const key = railText(alias);
    if (!citiesByAlias.has(key)) citiesByAlias.set(key, { city, alias });
  }
}
for (const [city, label, lat, lon, variants = ''] of terminals) {
  const name = city + ' ' + label;
  const station = { kind: 'station', name, lat, lon, city, country: cityByName.get(city).country, modes: ['train'] };
  const short = [label, ...variants.split('|')].filter(Boolean).map(railText);
  const keys = short.map(s => railText(city) + ' ' + s);
  // "Victoria", "Waterloo" and "Europe" on their own are ambiguous.
  keys.push(...short.filter(s => /^(st pancras|saint pancras|kings? cross|gare |montparnasse|saint lazare|part dieu)/.test(s)));
  stations.push({ station, keys });
}

// One insertion, deletion, substitution or adjacent transposition. Corrections
// are suggestions only: never rewrite a shorter real town or an address silently.
function oneEdit(a, b) {
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) [a, b] = [b, a];
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

export function trainPlaces(value) {
  const raw = value.trim();
  const key = railText(raw);
  if (!key) return { query: raw, local: [] };
  let named = citiesByAlias.get(key);
  let stationKey = key.replace(/ (?:railway |train )?station$/, '');
  // A country qualifier must agree with the named city. "Paris, Texas"
  // and "London, Ontario" stay with the live geocoder.
  if (!named && key.includes(' ')) {
    const words = key.split(' ');
    for (let n = words.length - 1; n > 0; n--) {
      const entry = citiesByAlias.get(words.slice(0, n).join(' '));
      if (!entry) continue;
      const tail = words.slice(n).join(' ');
      if (countryKeys(entry.city.country).has(tail) || homeNationKeys.get(entry.city.name)?.has(tail)) named = entry;
      else {
        stationKey = railText(entry.city.name + ' ' + tail).replace(/ (?:railway |train )?station$/, '');
      }
      break;
    }
  }
  if (named) {
    const { city, alias } = named;
    const exact = { ...city, alias };
    return { exact, query: city.name, local: [exact, ...stations.filter(s => s.station.city === city.name).map(s => s.station)] };
  }
  const hits = stations.filter(s => s.keys.some(s => s.startsWith(stationKey)));
  const exact = hits.find(s => s.keys.includes(stationKey))?.station;
  if (exact) return { exact, query: exact.name, local: [exact] };
  const prefixes = new Map(), corrections = new Map();
  if (key.length >= 2) for (const [k, { city, alias }] of citiesByAlias) {
    if (k.startsWith(key)) {
      if (!prefixes.has(city)) prefixes.set(city, { ...city, alias });
    } else if (!key.includes(' ') && !corrections.has(city) && oneEdit(key, k)) {
      corrections.set(city, { ...city, alias, correction: true });
    }
  }
  const candidates = prefixes.size || hits.length ? [...prefixes.values()] : [...corrections.values()];
  // Offer ambiguous short station names without ever auto-selecting them.
  if (['victoria', 'waterloo', 'paddington', 'euston'].includes(stationKey)) {
    hits.push(...stations.filter(s => s.keys.includes('london ' + stationKey)));
  }
  // Only canonicalise known places. Pass names like "Roma Termini" intact.
  return { query: raw, local: [...candidates.slice(0, 3), ...hits.map(s => s.station)] };
}

const pairs = [
  ['London','Paris','St Pancras International','Gare du Nord'],
  ['London','Brussels','St Pancras International','Midi / Zuid'],
  ['London','Amsterdam','St Pancras International','Centraal'],
  ['London','Lille','St Pancras International','Europe'],
  ['Paris','Brussels','Gare du Nord','Midi / Zuid'],
  ['Paris','Amsterdam','Gare du Nord','Centraal'],
  ['Paris','Lyon','Gare de Lyon','Part-Dieu'],
  ['London','Manchester','Euston','Piccadilly'], ['London','Edinburgh','King’s Cross','Waverley'],
  ['London','Gravesend','Bridge','']
];
export function trainPoint(place, other) {
  if (place.kind !== 'city') return place;
  const destination = other.kind === 'city' ? other.name : other.city;
  for (const [a, b, start, end] of pairs) {
    const label = place.name === a && destination === b ? start : place.name === b && destination === a ? end : '';
    if (label) return stations.find(s => s.station.name === place.name + ' ' + label)?.station || place;
  }
  return place;
}
