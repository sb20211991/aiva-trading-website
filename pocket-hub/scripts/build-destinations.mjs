#!/usr/bin/env node
/* Builds the worldwide destination list behind the Aiva Holidays "Where to?" box:
     public/destinations/world.txt      every country, Aiva's holiday islands/coasts/regions/resorts, and every city
                                        of 100,000+ people plus capitals and holiday resorts, with names in other
                                        languages. Fetched when someone starts typing (about 150 KB compressed).
     public/destinations/towns-<n>.txt  every other town of about 1,000+ people, in alphabetical slices of about
                                        40 KB compressed; world.txt lists where each slice starts, so only the slice
                                        holding what is being typed is fetched.

   Sources (all usable commercially, credited in the app as "GeoNames (CC BY 4.0)"):
   - GeoNames cities with 1,000+ people, region names and Catalan, Dutch, French, German, Italian, Portuguese and
     Spanish names (https://www.geonames.org/, CC BY 4.0), as packaged in the npm package i18n-cities 1.3.0 (MIT),
     the same source as aiva-rail-cities.js. Its data modules are read as text, never run.
   - GeoNames cities1000 (2020 snapshot, CC BY 4.0, npm package cities-with-1000 1.0.4): place types (capital,
     regional capital) and names in the Arabic, Chinese/Japanese/Korean and Cyrillic scripts.
   - i18n-iso-countries 7.14.0 (MIT): country names in English and 30+ other languages.
   - Aiva's own lists below: holiday islands, coasts, regions and resorts, and the places that come first when a
     traveller types the start of their name.

   Usage (from pocket-hub), with the three packages unpacked by `npm pack` in an empty folder:
     node scripts/build-destinations.mjs --cities <i18n-cities>/dist/data/cities-1000.js \
       --locales <i18n-cities>/dist/data/locales --geonames <cities-with-1000>/cities1000.txt \
       --countries <i18n-iso-countries>/langs [--out-dir public/destinations]
   Nothing is downloaded here, and the deploy does not run it: the built files are committed. */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { destText, parseDestinations, searchDestinations, loadTowns } from '../public/aiva-destinations.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith('--') ? [...acc, [v.slice(2), a[i + 1]]] : acc), []));
for (const need of ['cities', 'locales', 'geonames', 'countries']) if (!args[need]) { console.error(`Missing --${need}. See the header of this script.`); process.exit(2); }
const OUT_DIR = args['out-dir'] || new URL('../public/destinations', import.meta.url).pathname;
const CORE_POP = 100000;
/* Size of each towns slice before compression (about 40 KB gzipped). */
const SLICE_BYTES = 100 * 1024;

/* i18n-cities ships its data as `JSON.parse('<json>')` modules: take the string out and parse it, without running it. */
function moduleJSON(file) {
  const t = readFileSync(file, 'utf8'), a = t.indexOf("JSON.parse('"), b = t.lastIndexOf("')");
  if (a < 0 || b < a) throw new Error(`Unexpected format: ${file}`);
  const s = t.slice(a + 12, b);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\') { out += s[i]; continue; }
    const n = s[++i];
    if (n === "'") out += "'"; else if (n === '\\') out += '\\'; else throw new Error(`Unexpected escape \\${n} in ${file}`);
  }
  return JSON.parse(out);
}

/* ---------- Countries ---------- */
/* Friendly English names where the ISO list uses a formal one. */
const COUNTRY_NAME = {
  US: 'United States', GB: 'United Kingdom', RU: 'Russia', IR: 'Iran', KR: 'South Korea', KP: 'North Korea', SY: 'Syria',
  LA: 'Laos', MD: 'Moldova', TZ: 'Tanzania', VN: 'Vietnam', TW: 'Taiwan', BN: 'Brunei', VA: 'Vatican City', MK: 'North Macedonia',
  PS: 'Palestine', CZ: 'Czechia', TR: 'Turkey', CG: 'Republic of the Congo', CD: 'DR Congo', CI: 'Ivory Coast', GM: 'The Gambia',
  FM: 'Micronesia', FK: 'Falkland Islands', VG: 'British Virgin Islands', VI: 'US Virgin Islands', MF: 'Saint Martin',
  SX: 'Sint Maarten', BQ: 'Caribbean Netherlands', NL: 'Netherlands', AX: 'Åland Islands', PN: 'Pitcairn Islands', BO: 'Bolivia',
  VE: 'Venezuela', CV: 'Cape Verde', SZ: 'Eswatini', TL: 'Timor-Leste', BS: 'Bahamas', KN: 'Saint Kitts and Nevis', HK: 'Hong Kong',
  MO: 'Macau', AE: 'United Arab Emirates', BL: 'Saint Barthélemy', RE: 'Réunion', CW: 'Curaçao', TC: 'Turks and Caicos Islands'
};
const COUNTRY_EXTRA = {
  GB: ['Britain', 'Great Britain', 'UK'], US: ['USA', 'America', 'United States of America'], NL: ['Holland'],
  AE: ['UAE', 'Emirates'], CZ: ['Czech Republic'], TR: ['Türkiye'], CV: ['Cabo Verde'], CI: ["Côte d'Ivoire"],
  MK: ['Macedonia'], SZ: ['Swaziland'], MM: ['Burma'], KR: ['Korea'], VA: ['Vatican', 'Holy See'], KN: ['St Kitts and Nevis'],
  LC: ['St Lucia'], VC: ['St Vincent', 'St Vincent and the Grenadines'], BL: ['St Barts', 'St Barths', 'Saint Barts'],
  MF: ['St Martin'], SX: ['St Maarten'], SH: ['St Helena'], PM: ['St Pierre and Miquelon'], TT: ['Trinidad', 'Tobago'],
  BA: ['Bosnia'], MO: ['Macao'], PH: ['The Philippines'], MV: ['The Maldives'], GM: ['Gambia'], TC: ['Turks and Caicos'],
  IE: ['Republic of Ireland', 'Eire']
};
/* No holidays to uninhabited territories. */
const COUNTRY_SKIP = new Set(['BV', 'HM', 'UM', 'TF', 'IO', 'AQ', 'GS']);
/* Other languages whose country names are matched (Aiva's travellers, and the scripts the app supports). */
const COUNTRY_LANGS = ['es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'tr', 'ro', 'el', 'ru', 'ar', 'fa', 'ku', 'ur', 'zh', 'ja', 'ko', 'vi', 'id'];
/* Kurdish (Sorani) names for nearby and popular countries, which the ISO list does not have. */
const COUNTRY_CKB = { IQ: 'عێراق', TR: 'تورکیا', IR: 'ئێران', SY: 'سووریا', GB: 'بەریتانیا', DE: 'ئەڵمانیا', FR: 'فەرەنسا', ES: 'ئیسپانیا',
  IT: 'ئیتاڵیا', GR: 'یۆنان', AE: 'ئیمارات', EG: 'میسر', US: 'ئەمریکا', SA: 'سعوودیە', JO: 'ئوردن', LB: 'لوبنان', CY: 'قوبرس', GE: 'جۆرجیا' };
/* Countries most often booked as package holidays from the UK: they come first among equal matches. */
const HOLIDAY_COUNTRIES = new Set(('ES PT GR TR CY MT IT FR HR ME AL BG EG MA TN AE QA OM JO MV MU SC LK TH ID VN MY SG PH JP IN KE TZ ZA CV GM ' +
  'US CA MX DO JM BB LC AG BS CU AW CR BR AR PE AU NZ FJ IS NO FI AT CH NL BE DE CZ HU PL IE GB SI KH LA PF TC KY GD CW').split(' '));

const langs = Object.fromEntries(readdirSync(args.countries).filter(f => f.endsWith('.json'))
  .map(f => [f.replace('.json', ''), JSON.parse(readFileSync(join(args.countries, f), 'utf8')).countries]));
const asList = v => (Array.isArray(v) ? v : v ? [v] : []);
const countries = [];
for (const [cc, en] of Object.entries(langs.en)) {
  if (COUNTRY_SKIP.has(cc)) continue;
  const name = COUNTRY_NAME[cc] || asList(en)[0];
  const extra = [...asList(en), ...(COUNTRY_EXTRA[cc] || []), ...COUNTRY_LANGS.flatMap(l => asList(langs[l]?.[cc])), ...asList(COUNTRY_CKB[cc])];
  countries.push({ cc, name, extra, rank: 58 + (HOLIDAY_COUNTRIES.has(cc) ? 20 : 0) });
}
const countryName = new Map(countries.map(c => [c.cc, c.name]));

/* ---------- Holiday areas that are not towns: islands, coasts, regions, lakes, parks and small resorts ---------- */
/* [name, country, parent label, kind, other names] */
const AREAS = [
  ['Canary Islands', 'ES', '', 'Islands', 'Canaries|Islas Canarias'], ['Tenerife', 'ES', 'Canary Islands', 'Island'],
  ['Gran Canaria', 'ES', 'Canary Islands', 'Island'], ['Lanzarote', 'ES', 'Canary Islands', 'Island'], ['Fuerteventura', 'ES', 'Canary Islands', 'Island'],
  ['La Palma', 'ES', 'Canary Islands', 'Island'], ['La Gomera', 'ES', 'Canary Islands', 'Island'], ['El Hierro', 'ES', 'Canary Islands', 'Island'],
  ['Balearic Islands', 'ES', '', 'Islands', 'Balearics|Baleares|Illes Balears'], ['Majorca', 'ES', 'Balearic Islands', 'Island', 'Mallorca'],
  ['Menorca', 'ES', 'Balearic Islands', 'Island', 'Minorca'], ['Ibiza', 'ES', 'Balearic Islands', 'Island', 'Eivissa'],
  ['Formentera', 'ES', 'Balearic Islands', 'Island'], ['Costa del Sol', 'ES', 'Andalusia', 'Coast'], ['Costa Blanca', 'ES', 'Valencia', 'Coast'],
  ['Costa Brava', 'ES', 'Catalonia', 'Coast'], ['Costa Dorada', 'ES', 'Catalonia', 'Coast', 'Costa Daurada'],
  ['Costa de la Luz', 'ES', 'Andalusia', 'Coast'], ['Costa Cálida', 'ES', 'Murcia', 'Coast'], ['Costa de Almería', 'ES', 'Andalusia', 'Coast'],
  ['Andalusia', 'ES', '', 'Region', 'Andalucía'], ['Costa Adeje', 'ES', 'Tenerife', 'Resort'], ['Los Cristianos', 'ES', 'Tenerife', 'Resort'],
  ['Los Gigantes', 'ES', 'Tenerife', 'Resort'], ['Golf del Sur', 'ES', 'Tenerife', 'Resort'], ['Puerto de Mogán', 'ES', 'Gran Canaria', 'Resort', 'Mogan'],
  ['Puerto Rico de Gran Canaria', 'ES', 'Gran Canaria', 'Resort', 'Puerto Rico Gran Canaria'], ['Meloneras', 'ES', 'Gran Canaria', 'Resort'],
  ['Caleta de Fuste', 'ES', 'Fuerteventura', 'Resort', 'Caleta de Fustes'], ['Costa Calma', 'ES', 'Fuerteventura', 'Resort'],
  ['Morro Jable', 'ES', 'Fuerteventura', 'Resort'], ['Puerto Calero', 'ES', 'Lanzarote', 'Resort'], ['Cala Millor', 'ES', 'Majorca', 'Resort'],
  ['Playa de Palma', 'ES', 'Majorca', 'Resort', 'El Arenal'], ['Puerto Pollensa', 'ES', 'Majorca', 'Resort'], ['Puerto Alcudia', 'ES', 'Majorca', 'Resort'],
  ['Sa Coma', 'ES', 'Majorca', 'Resort'], ['Playa den Bossa', 'ES', 'Ibiza', 'Resort', "Playa d'en Bossa"], ['Cala en Bosch', 'ES', 'Menorca', 'Resort', "Cala'n Bosch"],
  ['La Manga', 'ES', 'Murcia', 'Resort', 'La Manga del Mar Menor'],
  ['Algarve', 'PT', '', 'Region'], ['Madeira', 'PT', '', 'Island', 'Madeira Islands'], ['Azores', 'PT', '', 'Islands', 'Açores'],
  ['Porto Santo', 'PT', 'Madeira', 'Island'], ['Praia da Luz', 'PT', 'Algarve', 'Resort'], ['Praia da Rocha', 'PT', 'Algarve', 'Resort'],
  ['Crete', 'GR', '', 'Island', 'Kriti'], ['Corfu', 'GR', 'Ionian Islands', 'Island', 'Kerkyra'], ['Rhodes', 'GR', 'Dodecanese', 'Island', 'Rodos'],
  ['Kos', 'GR', 'Dodecanese', 'Island'], ['Zante', 'GR', 'Ionian Islands', 'Island', 'Zakynthos'],
  ['Kefalonia', 'GR', 'Ionian Islands', 'Island', 'Cephalonia|Kefallonia'], ['Lefkada', 'GR', 'Ionian Islands', 'Island', 'Lefkas'],
  ['Santorini', 'GR', 'Cyclades', 'Island', 'Thira|Thera'], ['Mykonos', 'GR', 'Cyclades', 'Island'], ['Paros', 'GR', 'Cyclades', 'Island'],
  ['Naxos', 'GR', 'Cyclades', 'Island'], ['Skiathos', 'GR', 'Sporades', 'Island'], ['Skopelos', 'GR', 'Sporades', 'Island'],
  ['Thassos', 'GR', 'North Aegean', 'Island', 'Thasos'], ['Samos', 'GR', 'North Aegean', 'Island'], ['Lesbos', 'GR', 'North Aegean', 'Island', 'Lesvos'],
  ['Karpathos', 'GR', 'Dodecanese', 'Island'], ['Halkidiki', 'GR', 'Central Macedonia', 'Peninsula', 'Chalkidiki'],
  ['Peloponnese', 'GR', '', 'Region', 'Peloponnisos'], ['Greek Islands', 'GR', '', 'Islands'], ['Cyclades', 'GR', '', 'Islands'],
  ['Ionian Islands', 'GR', '', 'Islands'], ['Dodecanese', 'GR', '', 'Islands'], ['Hersonissos', 'GR', 'Crete', 'Resort', 'Chersonissos|Limenas Chersonisou'],
  ['Stalis', 'GR', 'Crete', 'Resort', 'Stalida'], ['Agia Marina', 'GR', 'Crete', 'Resort'], ['Platanias', 'GR', 'Crete', 'Resort'],
  ['Georgioupolis', 'GR', 'Crete', 'Resort'], ['Lindos', 'GR', 'Rhodes', 'Resort'], ['Pefkos', 'GR', 'Rhodes', 'Resort', 'Pefki'],
  ['Kiotari', 'GR', 'Rhodes', 'Resort'], ['Kolymbia', 'GR', 'Rhodes', 'Resort'], ['Tigaki', 'GR', 'Kos', 'Resort'], ['Kavos', 'GR', 'Corfu', 'Resort'],
  ['Sidari', 'GR', 'Corfu', 'Resort'], ['Kassiopi', 'GR', 'Corfu', 'Resort'], ['Acharavi', 'GR', 'Corfu', 'Resort'], ['Dassia', 'GR', 'Corfu', 'Resort'],
  ['Laganas', 'GR', 'Zante', 'Resort'], ['Tsilivi', 'GR', 'Zante', 'Resort'], ['Alykes', 'GR', 'Zante', 'Resort'], ['Kalamaki', 'GR', 'Zante', 'Resort'],
  ['Skala', 'GR', 'Kefalonia', 'Resort'], ['Nidri', 'GR', 'Lefkada', 'Resort'], ['Kamari', 'GR', 'Santorini', 'Resort'], ['Perissa', 'GR', 'Santorini', 'Resort'],
  ['Hanioti', 'GR', 'Halkidiki', 'Resort'],
  ['Gozo', 'MT', '', 'Island'], ['Comino', 'MT', '', 'Island'], ['Qawra', 'MT', '', 'Resort'], ['Bugibba', 'MT', '', 'Resort', 'Buġibba'],
  ['North Cyprus', 'CY', '', 'Region', 'Northern Cyprus'], ['Coral Bay', 'CY', 'Paphos', 'Resort'],
  ['Sicily', 'IT', '', 'Island', 'Sicilia'], ['Sardinia', 'IT', '', 'Island', 'Sardegna'], ['Lake Garda', 'IT', '', 'Lake', 'Lago di Garda|Garda Lake'],
  ['Lake Como', 'IT', '', 'Lake', 'Lago di Como'], ['Lake Maggiore', 'IT', '', 'Lake', 'Lago Maggiore'], ['Italian Lakes', 'IT', '', 'Region'],
  ['Amalfi Coast', 'IT', 'Campania', 'Coast', 'Costiera Amalfitana'], ['Tuscany', 'IT', '', 'Region', 'Toscana'], ['Puglia', 'IT', '', 'Region', 'Apulia'],
  ['Capri', 'IT', 'Campania', 'Island'], ['Ischia', 'IT', 'Campania', 'Island'], ['Cinque Terre', 'IT', 'Liguria', 'Coast'],
  ['Italian Riviera', 'IT', 'Liguria', 'Coast'], ['Dolomites', 'IT', '', 'Mountains', 'Dolomiti'], ['Costa Smeralda', 'IT', 'Sardinia', 'Coast'],
  ['French Riviera', 'FR', '', 'Coast', "Côte d'Azur|Cote d Azur"], ['Provence', 'FR', '', 'Region'], ['Corsica', 'FR', '', 'Island', 'Corse'],
  ['Brittany', 'FR', '', 'Region', 'Bretagne'], ['Dordogne', 'FR', '', 'Region'], ['French Alps', 'FR', '', 'Mountains'],
  ['Normandy', 'FR', '', 'Region', 'Normandie'], ['Loire Valley', 'FR', '', 'Region'],
  ['Dalmatia', 'HR', '', 'Coast', 'Dalmatian Coast|Dalmacija'], ['Istria', 'HR', '', 'Peninsula', 'Istra'], ['Hvar', 'HR', 'Dalmatia', 'Island'],
  ['Brač', 'HR', 'Dalmatia', 'Island'], ['Korčula', 'HR', 'Dalmatia', 'Island'], ['Krk', 'HR', 'Kvarner', 'Island'],
  ['Bečići', 'ME', 'Budva', 'Resort'], ['Albanian Riviera', 'AL', '', 'Coast'], ['Ksamil', 'AL', 'Sarandë', 'Resort'],
  ['Sunny Beach', 'BG', 'Burgas', 'Resort', 'Slanchev Bryag'], ['Golden Sands', 'BG', 'Varna', 'Resort', 'Zlatni Pyasatsi'],
  ['Albena', 'BG', 'Dobrich', 'Resort'], ['Lake Balaton', 'HU', '', 'Lake', 'Balaton'], ['Lake Bled', 'SI', '', 'Lake'],
  ['Turquoise Coast', 'TR', '', 'Coast', 'Turkish Riviera'], ['Turkish Aegean', 'TR', '', 'Coast', 'Aegean Coast'], ['Cappadocia', 'TR', '', 'Region', 'Kapadokya'],
  ['Bodrum Peninsula', 'TR', 'Muğla', 'Peninsula'], ['Gümbet', 'TR', 'Bodrum', 'Resort'], ['Lara Beach', 'TR', 'Antalya', 'Resort', 'Lara'],
  ['Altınkum', 'TR', 'Didim', 'Resort'], ['Ovacık', 'TR', 'Fethiye', 'Resort'], ['Hisarönü', 'TR', 'Fethiye', 'Resort'],
  ['Monte Carlo', 'MC', '', 'District', 'Monte-Carlo'],
  ['Red Sea Riviera', 'EG', '', 'Coast', 'Red Sea'], ['Sinai', 'EG', '', 'Peninsula'], ['Makadi Bay', 'EG', 'Red Sea', 'Resort'],
  ['Soma Bay', 'EG', 'Red Sea', 'Resort'], ['Sahl Hasheesh', 'EG', 'Red Sea', 'Resort'], ['Naama Bay', 'EG', 'South Sinai', 'Resort'],
  ['Taba', 'EG', 'South Sinai', 'Resort'], ['Nile Valley', 'EG', '', 'Region'],
  ['Djerba', 'TN', '', 'Island', 'Jerba'], ['Port El Kantaoui', 'TN', 'Sousse', 'Resort'], ['Taghazout', 'MA', 'Agadir', 'Resort'],
  ['Sal', 'CV', '', 'Island', 'Ilha do Sal'], ['Boa Vista', 'CV', '', 'Island'],
  ['Caribbean', '', '', 'Region', 'Caribbean Islands|West Indies'], ['Antigua', 'AG', '', 'Island'], ['Barbuda', 'AG', '', 'Island'],
  ['Tobago', 'TT', '', 'Island'], ['Trinidad', 'TT', '', 'Island'], ['Riviera Maya', 'MX', 'Quintana Roo', 'Coast'],
  ['Yucatán Peninsula', 'MX', '', 'Peninsula', 'Yucatan'], ['Los Cabos', 'MX', 'Baja California Sur', 'Resort area', 'Cabo'],
  ['Puerto Morelos', 'MX', 'Quintana Roo', 'Resort'], ['Bávaro', 'DO', 'Punta Cana', 'Resort'], ['Uvero Alto', 'DO', 'Punta Cana', 'Resort'],
  ['Cayo Coco', 'CU', '', 'Island'], ['Cayo Santa María', 'CU', '', 'Island'], ['Guardalavaca', 'CU', 'Holguín', 'Resort'],
  ['Runaway Bay', 'JM', '', 'Resort'], ['Bonaire', 'BQ', '', 'Island'], ['St Kitts', 'KN', '', 'Island', 'Saint Kitts'],
  ['Nevis', 'KN', '', 'Island'], ['Grand Cayman', 'KY', '', 'Island'], ['Providenciales', 'TC', '', 'Island'],
  ['Florida', 'US', '', 'State'], ['Florida Keys', 'US', 'Florida', 'Islands', 'The Keys'], ['Hawaii', 'US', '', 'State', 'Hawaiian Islands'],
  ['Maui', 'US', 'Hawaii', 'Island'], ['Oahu', 'US', 'Hawaii', 'Island'], ['Kauai', 'US', 'Hawaii', 'Island'], ['Big Island', 'US', 'Hawaii', 'Island', 'Hawaii Island'],
  ['California', 'US', '', 'State'], ['New England', 'US', '', 'Region'], ['Alaska', 'US', '', 'State'], ['Grand Canyon', 'US', 'Arizona', 'National park'],
  ['Canadian Rockies', 'CA', '', 'Mountains', 'Rocky Mountains'],
  ['Bali', 'ID', '', 'Island'], ['Lombok', 'ID', '', 'Island'], ['Gili Islands', 'ID', 'Lombok', 'Islands', 'Gili'],
  ['Seminyak', 'ID', 'Bali', 'Resort'], ['Nusa Dua', 'ID', 'Bali', 'Resort'], ['Sanur', 'ID', 'Bali', 'Resort'], ['Jimbaran', 'ID', 'Bali', 'Resort'],
  ['Canggu', 'ID', 'Bali', 'Resort'],
  ['Phuket', 'TH', '', 'Island'], ['Koh Samui', 'TH', '', 'Island', 'Ko Samui|Samui'], ['Koh Phangan', 'TH', '', 'Island', 'Ko Pha Ngan'],
  ['Phi Phi Islands', 'TH', 'Krabi', 'Islands', 'Koh Phi Phi|Ko Phi Phi'], ['Koh Lanta', 'TH', 'Krabi', 'Island', 'Ko Lanta'],
  ['Koh Tao', 'TH', '', 'Island', 'Ko Tao'], ['Khao Lak', 'TH', 'Phang Nga', 'Resort'], ['Karon', 'TH', 'Phuket', 'Resort', 'Karon Beach'],
  ['Kata Beach', 'TH', 'Phuket', 'Resort', 'Kata'], ['Patong', 'TH', 'Phuket', 'Resort', 'Patong Beach'],
  ['Langkawi', 'MY', '', 'Island'], ['Penang', 'MY', '', 'Island', 'Pulau Pinang'], ['Goa', 'IN', '', 'State'], ['Kerala', 'IN', '', 'State'],
  ['Rajasthan', 'IN', '', 'State'], ['Boracay', 'PH', '', 'Island'], ['Palawan', 'PH', '', 'Island'], ['Hainan', 'CN', '', 'Island'],
  ['Okinawa', 'JP', '', 'Islands'], ['Jeju Island', 'KR', '', 'Island', 'Jeju'], ['Ha Long Bay', 'VN', '', 'Bay', 'Halong Bay'],
  ['Phu Quoc', 'VN', '', 'Island'], ['Dead Sea', 'JO', '', 'Lake'], ['Petra', 'JO', '', 'Historic site'], ['Wadi Rum', 'JO', '', 'Desert'],
  ['Zanzibar', 'TZ', '', 'Island', 'Unguja'], ['Nungwi', 'TZ', 'Zanzibar', 'Resort'], ['Serengeti', 'TZ', '', 'National park'],
  ['Masai Mara', 'KE', '', 'Reserve', 'Maasai Mara'], ['Diani Beach', 'KE', 'Kwale', 'Resort', 'Diani'], ['Watamu', 'KE', 'Kilifi', 'Resort'],
  ['Kruger National Park', 'ZA', '', 'National park', 'Kruger'], ['Garden Route', 'ZA', '', 'Coast'],
  ['Mahé', 'SC', '', 'Island'], ['Praslin', 'SC', '', 'Island'], ['La Digue', 'SC', '', 'Island'], ['Belle Mare', 'MU', '', 'Resort'],
  ['Bora Bora', 'PF', '', 'Island'], ['Tahiti', 'PF', '', 'Island'], ['Great Barrier Reef', 'AU', 'Queensland', 'Reef'],
  ['Queensland', 'AU', '', 'State'], ['Whitsunday Islands', 'AU', 'Queensland', 'Islands', 'Whitsundays'], ['Tasmania', 'AU', '', 'Island'],
  ['Lapland', 'FI', '', 'Region', 'Finnish Lapland'], ['Norwegian Fjords', 'NO', '', 'Region', 'Fjords'], ['Swiss Alps', 'CH', '', 'Mountains'],
  ['Tyrol', 'AT', '', 'Region', 'Tirol|Austrian Alps'], ['Bavaria', 'DE', '', 'Region', 'Bayern'], ['Black Forest', 'DE', '', 'Region', 'Schwarzwald'],
  ['England', 'GB', '', 'Country (UK)'], ['Scotland', 'GB', '', 'Country (UK)'], ['Wales', 'GB', '', 'Country (UK)', 'Cymru'],
  ['Northern Ireland', 'GB', '', 'Country (UK)'], ['Scottish Highlands', 'GB', 'Scotland', 'Region', 'Highlands'],
  ['Lake District', 'GB', 'England', 'Region', 'The Lakes'], ['Cornwall', 'GB', 'England', 'County'], ['Isle of Wight', 'GB', 'England', 'Island'],
  ['Isle of Skye', 'GB', 'Scotland', 'Island', 'Skye'], ['Channel Islands', 'JE', '', 'Islands'],
  ['Kurdistan Region', 'IQ', '', 'Region', 'Kurdistan|هەرێمی کوردستان|إقليم كوردستان'],
  ['Patagonia', 'AR', '', 'Region'], ['Galápagos Islands', 'EC', '', 'Islands', 'Galapagos'], ['Machu Picchu', 'PE', 'Cusco', 'Historic site'],
  ['Fernando de Noronha', 'BR', 'Pernambuco', 'Island'], ['Iguazu Falls', 'AR', 'Misiones', 'Waterfalls', 'Iguaçu Falls|Iguassu Falls'],
  ['Jericoacoara', 'BR', 'Ceará', 'Resort', 'Jeri']
];

/* Short names and old names people still type, for places whose GeoNames name is different. "Name:CC" as in GeoNames. */
const MANUAL_NAMES = {
  'New York City:US': ['NYC', 'NY', 'New York'], 'Los Angeles:US': ['LA'], 'Las Vegas:US': ['Vegas'], 'San Francisco:US': ['SF'],
  'Washington:US': ['Washington DC', 'DC'], 'Kyiv:UA': ['Kiev'], 'Mexico City:MX': ['CDMX'], 'Rio de Janeiro:BR': ['Rio'],
  'Erbil:IQ': ['Hawler', 'Hewlêr', 'هەولێر', 'أربيل'], 'Sulaymaniyah:IQ': ['Slemani', 'Sulaimani', 'Suleimani', 'سلێمانی', 'السليمانية'],
  'Dihok:IQ': ['Duhok', 'Dohuk', 'دهۆک', 'دهوك'], 'Fes:MA': ['Fez'], 'Beijing:CN': ['Peking'], 'Guangzhou:CN': ['Canton'],
  'Kolkata:IN': ['Calcutta'], 'Chennai:IN': ['Madras'], 'Bengaluru:IN': ['Bangalore'], 'Yangon:MM': ['Rangoon'], 'Ho Chi Minh City:VN': ['Saigon'],
  'Mumbai:IN': ['Bombay'], 'Istanbul:TR': ['İstanbul', 'Stamboul'], 'Marrakesh:MA': ['Marrakech'], 'Hurghada:EG': ['Al Ghardaqah'],
  'Sharm el-Sheikh:EG': ['Sharm', 'Sharm El Sheikh'], 'Palma:ES': ['Palma de Mallorca', 'Palma Majorca'], 'Mahón:ES': ['Mahon', 'Maó'],
  'Kerkyra:GR': ['Corfu Town'], 'Heraklion:GR': ['Iraklio', 'Iraklion'], 'Chania:GR': ['Hania', 'Xania']
};
/* The best known come first among equal matches; single resorts a little after islands and regions. */
const FEATURED_AREAS = new Set(['Tenerife', 'Majorca', 'Algarve', 'Crete', 'Canary Islands', 'Bali', 'Lanzarote', 'Gran Canaria', 'Ibiza',
  'Corfu', 'Rhodes', 'Zante', 'Costa del Sol', 'Fuerteventura', 'Menorca', 'Kos', 'Madeira', 'Zanzibar', 'Phuket', 'Santorini', 'Florida', 'Sicily']);
const areaRank = (name, kind) => (kind === 'Resort' ? 66 : 72) + (FEATURED_AREAS.has(name) ? 6 : 0);

/* ---------- Resorts and cities that come first among equal matches ---------- */
/* "Name:CC", separated by spaces. Each must be a GeoNames place of that name (in English or another listed name). */
const HOLIDAY_PLACES = `
Benidorm:ES Alicante:ES Málaga:ES Torremolinos:ES Benalmádena:ES Fuengirola:ES Marbella:ES Nerja:ES Estepona:ES Almería:ES Roquetas de Mar:ES
Mojácar:ES Seville:ES Granada:ES Córdoba:ES Cádiz:ES Barcelona:ES Salou:ES Cambrils:ES Lloret de Mar:ES Tossa de Mar:ES Sitges:ES Calella:ES
Madrid:ES Valencia:ES Bilbao:ES San Sebastián:ES Palma:ES Alcúdia:ES Magaluf:ES Santa Ponsa:ES Cala d'Or:ES Port de Pollença:ES
Sóller:ES Sant Antoni de Portmany:ES Mahón:ES Ciutadella:ES Santa Cruz de Tenerife:ES Playa de las Américas:ES Adeje:ES
Puerto de la Cruz:ES Las Palmas de Gran Canaria:ES Maspalomas:ES Playa del Inglés:ES Arrecife:ES Puerto del Carmen:ES
Playa Blanca:ES Costa Teguise:ES Corralejo:ES Torrevieja:ES Calpe:ES Jávea:ES Dénia:ES Altea:ES Peñíscola:ES Tarragona:ES
Lisbon:PT Porto:PT Faro:PT Albufeira:PT Lagos:PT Portimão:PT Vilamoura:PT Quarteira:PT Tavira:PT Funchal:PT Cascais:PT Sintra:PT Ponta Delgada:PT
Armação de Pêra:PT Alvor:PT Carvoeiro:PT
Athens:GR Thessaloniki:GR Heraklion:GR Chania:GR Rethymno:GR Agios Nikolaos:GR Elounda:GR Malia:GR Kardamaina:GR Kefalos:GR
Faliraki:GR Ialysos:GR Kerkyra:GR Zakynthos:GR Argostoli:GR Parga:GR Fira:GR Oia:GR Nafplio:GR Kalamata:GR
Istanbul:TR Antalya:TR Alanya:TR Side:TR Belek:TR Kemer:TR Bodrum:TR Turgutreis:TR Yalıkavak:TR Marmaris:TR İçmeler:TR Fethiye:TR
Ölüdeniz:TR Kalkan:TR Kaş:TR Dalaman:TR Dalyan:TR Didim:TR Kuşadası:TR İzmir:TR Çeşme:TR Göreme:TR Ürgüp:TR
Paphos:CY Limassol:CY Larnaca:CY Ayia Napa:CY Protaras:CY Polis:CY Peyia:CY Kyrenia:CY Famagusta:CY Nicosia:CY
Valletta:MT Sliema:MT St. Julian's:MT Mellieħa:MT Saint Paul's Bay:MT Marsaskala:MT
Rome:IT Florence:IT Venice:IT Milan:IT Naples:IT Sorrento:IT Positano:IT Amalfi:IT Taormina:IT Palermo:IT Catania:IT Cagliari:IT Olbia:IT
Alghero:IT Rimini:IT Riccione:IT Riva del Garda:IT Garda:IT Sirmione:IT Bardolino:IT Lazise:IT Malcesine:IT Desenzano del Garda:IT
Limone sul Garda:IT Como:IT Bellagio:IT Stresa:IT Pisa:IT Siena:IT Lucca:IT Verona:IT Bologna:IT Genoa:IT Sanremo:IT Bari:IT Lecce:IT
Polignano a Mare:IT Matera:IT Cortina d'Ampezzo:IT
Paris:FR Nice:FR Cannes:FR Antibes:FR Saint-Tropez:FR Menton:FR Marseille:FR Avignon:FR Lyon:FR Bordeaux:FR Biarritz:FR Chamonix:FR
Ajaccio:FR Bastia:FR Calvi:FR Porto-Vecchio:FR La Rochelle:FR Strasbourg:FR Montpellier:FR Toulouse:FR Carcassonne:FR Monaco:MC
Dubrovnik:HR Split:HR Zadar:HR Pula:HR Rovinj:HR Poreč:HR Makarska:HR Bol:HR Šibenik:HR Opatija:HR Zagreb:HR Cavtat:HR Trogir:HR Omiš:HR
Budva:ME Kotor:ME Herceg Novi:ME Petrovac:ME Ulcinj:ME Tivat:ME Sarandë:AL Durrës:AL Tirana:AL Vlorë:AL Himarë:AL
Nesebar:BG Varna:BG Burgas:BG Sozopol:BG Bansko:BG Sofia:BG
Hurghada:EG Sharm el-Sheikh:EG Marsa Alam:EG El Gouna:EG Dahab:EG Luxor:EG Aswan:EG Cairo:EG Giza:EG Alexandria:EG Safaga:EG
Marrakesh:MA Agadir:MA Essaouira:MA Fes:MA Tangier:MA Chefchaouen:MA
Hammamet:TN Sousse:TN Monastir:TN Houmt Souk:TN Mahdia:TN Tunis:TN Tabarka:TN
Dubai:AE Abu Dhabi:AE Ras al-Khaimah:AE Sharjah:AE Fujairah:AE Ajman:AE Doha:QA Muscat:OM Salalah:OM Aqaba:JO Amman:JO Wadi Musa:JO
Jeddah:SA Mecca:SA Medina:SA Manama:BH Tel Aviv:IL Jerusalem:IL Eilat:IL Beirut:LB Erbil:IQ Sulaymaniyah:IQ Duhok:IQ
Male:MV Colombo:LK Negombo:LK Galle:LK Bentota:LK Kandy:LK Hikkaduwa:LK
Panaji:IN Calangute:IN Candolim:IN Mumbai:IN New Delhi:IN Agra:IN Jaipur:IN Udaipur:IN Kochi:IN
Bangkok:TH Krabi:TH Ao Nang:TH Pattaya:TH Hua Hin:TH Chiang Mai:TH Chiang Rai:TH
Hanoi:VN Ho Chi Minh City:VN Hoi An:VN Da Nang:VN Nha Trang:VN Ha Long:VN Hue:VN Siem Reap:KH Phnom Penh:KH Luang Prabang:LA
Kuala Lumpur:MY George Town:MY Kota Kinabalu:MY Malacca:MY Singapore:SG
Denpasar:ID Kuta:ID Ubud:ID Jakarta:ID Yogyakarta:ID Manila:PH Cebu City:PH
Beijing:CN Shanghai:CN Hong Kong:HK Macau:MO Guangzhou:CN Xi'an:CN Guilin:CN Sanya:CN Chengdu:CN
Tokyo:JP Kyoto:JP Osaka:JP Hiroshima:JP Nara:JP Sapporo:JP Naha:JP Fukuoka:JP Seoul:KR Busan:KR Jeju City:KR Taipei:TW
Mombasa:KE Malindi:KE Nairobi:KE Arusha:TZ Dar es Salaam:TZ
Cape Town:ZA Durban:ZA Johannesburg:ZA Knysna:ZA Plettenberg Bay:ZA Stellenbosch:ZA
Port Louis:MU Grand Baie:MU Flic en Flac:MU Victoria:SC Banjul:GM Serekunda:GM Santa Maria:CV Sal Rei:CV Espargos:CV
Windhoek:NA Victoria Falls:ZW Livingstone:ZM Kigali:RW
New York City:US Orlando:US Kissimmee:US Miami:US Miami Beach:US Fort Lauderdale:US Tampa:US Clearwater:US Key West:US Fort Myers:US
Las Vegas:US Los Angeles:US San Francisco:US San Diego:US Honolulu:US Boston:US Washington:US Chicago:US New Orleans:US Nashville:US
Memphis:US Seattle:US Anaheim:US Palm Springs:US Phoenix:US Scottsdale:US Denver:US Atlanta:US Savannah:US Charleston:US Myrtle Beach:US
Austin:US San Antonio:US
Toronto:CA Vancouver:CA Montreal:CA Québec:CA Calgary:CA Banff:CA Whistler:CA Niagara Falls:CA Ottawa:CA Halifax:CA
Cancún:MX Playa del Carmen:MX Tulum:MX Cozumel:MX Puerto Vallarta:MX Cabo San Lucas:MX San José del Cabo:MX Mexico City:MX Mazatlán:MX
Acapulco:MX Oaxaca:MX Mérida:MX
Punta Cana:DO Puerto Plata:DO Sosúa:DO Cabarete:DO La Romana:DO Santo Domingo:DO Varadero:CU Havana:CU Trinidad:CU Holguín:CU
Montego Bay:JM Negril:JM Ocho Rios:JM Kingston:JM Bridgetown:BB Speightstown:BB Castries:LC Gros Islet:LC Soufrière:LC Saint John's:AG
Nassau:BS Freeport:BS Oranjestad:AW Willemstad:CW Kralendijk:BQ George Town:KY Philipsburg:SX Marigot:MF Gustavia:BL
Charlotte Amalie:VI Road Town:VG San Juan:PR Basseterre:KN Kingstown:VC Saint George's:GD Scarborough:TT Port of Spain:TT
San José:CR Panama City:PA Cartagena:CO Bogotá:CO Medellín:CO Lima:PE Cusco:PE Quito:EC
Rio de Janeiro:BR São Paulo:BR Salvador:BR Florianópolis:BR Armação dos Búzios:BR Foz do Iguaçu:BR Recife:BR Fortaleza:BR Natal:BR Maceió:BR
Porto Seguro:BR Paraty:BR Manaus:BR Buenos Aires:AR Mendoza:AR San Carlos de Bariloche:AR Ushuaia:AR El Calafate:AR Puerto Iguazú:AR
Santiago:CL Valparaíso:CL Montevideo:UY Punta del Este:UY La Paz:BO
Sydney:AU Melbourne:AU Brisbane:AU Gold Coast:AU Cairns:AU Perth:AU Adelaide:AU Darwin:AU Hobart:AU Port Douglas:AU Byron Bay:AU Airlie Beach:AU
Auckland:NZ Wellington:NZ Queenstown:NZ Rotorua:NZ Christchurch:NZ Nadi:FJ Suva:FJ Papeete:PF
London:GB Edinburgh:GB Glasgow:GB Liverpool:GB Manchester:GB York:GB Bath:GB Cardiff:GB Belfast:GB Inverness:GB Newquay:GB Blackpool:GB
Brighton:GB Bournemouth:GB Torquay:GB Windermere:GB Dublin:IE Galway:IE Killarney:IE Cork:IE
Amsterdam:NL Brussels:BE Bruges:BE Antwerp:BE Ghent:BE Luxembourg:LU Berlin:DE Munich:DE Hamburg:DE Cologne:DE Frankfurt am Main:DE
Dresden:DE Heidelberg:DE Nuremberg:DE Vienna:AT Salzburg:AT Innsbruck:AT Kitzbühel:AT Mayrhofen:AT Sankt Anton am Arlberg:AT Zell am See:AT
Sölden:AT Zürich:CH Geneva:CH Lucerne:CH Interlaken:CH Zermatt:CH Grindelwald:CH Sankt Moritz:CH Davos:CH Lugano:CH
Prague:CZ Český Krumlov:CZ Karlovy Vary:CZ Budapest:HU Kraków:PL Warsaw:PL Gdańsk:PL Zakopane:PL Wrocław:PL Bratislava:SK
Ljubljana:SI Bled:SI Piran:SI Belgrade:RS Sarajevo:BA Mostar:BA Skopje:MK Ohrid:MK Bucharest:RO Brașov:RO
Tallinn:EE Riga:LV Vilnius:LT Helsinki:FI Rovaniemi:FI Stockholm:SE Gothenburg:SE Kiruna:SE Oslo:NO Bergen:NO Tromsø:NO Copenhagen:DK
Reykjavík:IS Akureyri:IS Tbilisi:GE Batumi:GE Yerevan:AM Baku:AZ Samarkand:UZ Bukhara:UZ
`.trim().split(/(?<=:[A-Z]{2})\s+/).map(s => s.trim()).filter(Boolean);

/* ---------- Cities and towns ---------- */
const world = moduleJSON(args.cities);
const LOCALES = readdirSync(args.locales).filter(f => /^[a-z]{2}\.js$/.test(f)).map(f => f.slice(0, 2));
const translations = new Map();
for (const l of LOCALES) for (const [id, name] of Object.entries(moduleJSON(join(args.locales, `${l}.js`)).cities || {})) {
  const list = translations.get(id);
  if (list) list.push(name); else translations.set(id, [name]);
}
/* GeoNames 2020: place type and the names written in other scripts, joined on the GeoNames id. */
const older = new Map();
for (const line of readFileSync(args.geonames, 'utf8').split('\n')) {
  const f = line.split('\t');
  if (f.length > 14) older.set(f[0], { fcode: f[7], alts: f[3] ? f[3].split(',') : [] });
}
const SKIP_CODES = new Set(['PPLH', 'PPLQ', 'PPLW', 'PPLCH']);
const places = [];
for (const [id, name, , , cc, adm, pop] of world.cities) {
  const old = older.get(String(id)) || { fcode: '', alts: [] };
  if (!name || SKIP_CODES.has(old.fcode) || COUNTRY_SKIP.has(cc) || !countryName.has(cc)) continue;
  places.push({ id: String(id), name, cc, region: world.regions[`${cc}.${adm}`] || '', pop: Number(pop) || 0, fcode: old.fcode,
    alts: old.alts, translated: translations.get(String(id)) || [], holiday: false });
}

/* Holiday boost: the most populous place in that country with that name (English, translated or another name). */
const byKey = new Map();
for (const p of places) for (const k of new Set([p.name, ...p.translated, ...p.alts].map(destText))) {
  if (!k) continue;
  const list = byKey.get(`${k}|${p.cc}`);
  if (list) list.push(p); else byKey.set(`${k}|${p.cc}`, [p]);
}
const missing = [];
for (const entry of HOLIDAY_PLACES) {
  const [name, cc] = entry.split(/:(?=[A-Z]{2}$)/);
  const list = byKey.get(`${destText(name)}|${cc}`);
  if (!list) { missing.push(entry); continue; }
  const exact = list.filter(p => destText(p.name) === destText(name));
  (exact.length ? exact : list).sort((a, b) => b.pop - a.pop)[0].holiday = true;
}

/* An island, region or resort in Aiva's list replaces a town of exactly the same name in the same country. */
const areaIds = new Set(AREAS.map(([name, cc]) => `${destText(name)}|${cc}`));
const kept = places.filter(p => !areaIds.has(`${destText(p.name)}|${p.cc}`));

/* Rank 0-99: size (log of population), capital, regional capital, holiday popularity; city districts a little lower. */
for (const p of kept) {
  let rank = Math.round((Math.log10(Math.max(p.pop, 100)) - 2) * 11);
  if (p.fcode === 'PPLC') rank += 12; else if (p.fcode === 'PPLA') rank += 4; else if (p.fcode === 'PPLA2') rank += 1;
  if (p.fcode === 'PPLX') rank -= 8;
  if (p.holiday) rank += 22;
  if (p.holiday) rank = Math.max(rank, 55);
  p.rank = Math.max(0, Math.min(95, rank));
  p.core = p.pop >= CORE_POP || p.holiday || p.fcode === 'PPLC' || (p.fcode === 'PPLA' && p.pop >= 50000);
}
kept.sort((a, b) => b.rank - a.rank || b.pop - a.pop || a.name.localeCompare(b.name));

/* ---------- Search keys ---------- */
/* Russian, Ukrainian, Belarusian, Bulgarian and Serbian Cyrillic in Latin letters, to prefer the form that matches the
   place's Latin name (Москва for Moscow/Moskva, not Belarusian Масква). */
const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', ё: 'e', є: 'ye', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'yi', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', ђ: 'dj', ј: 'j', љ: 'lj', њ: 'nj', ћ: 'c', џ: 'dz' };
const cyrLatin = s => [...destText(s)].map(c => CYR[c] ?? c).join('');
const LATIN = /^[\p{Script=Latin}\p{M}\s\-'’.,]+$/u, ARABIC = /\p{Script=Arabic}/u, CYRILLIC = /\p{Script=Cyrillic}/u;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const ARABIC_SCRIPT_COUNTRIES = new Set('IQ SY IR SA AE EG JO LB KW QA BH OM YE MA DZ TN LY SD PS AF PK'.split(' '));
const KURDISH_COUNTRIES = new Set('IQ IR SY TR'.split(' '));
const CJK_COUNTRIES = new Set('CN JP KR TW HK MO'.split(' '));
const CYRILLIC_COUNTRIES = new Set('RU UA BY KZ KG BG RS MK MN TJ'.split(' '));
/* Names of an administrative area rather than the place ("Erbil Governorate", "Ciutat de ...", 省, 県). */
const ADMIN_WORDS = /\b(province|provincia|governorate|district|municipality|municipio|municipalite|county|prefecture|oblast|region|state of|city of|ciutat de|citta di|cidade de|gemeente|kommune)\b|^(محافظه|استان|شهرستان|ولايه|ولایت)\s|[省県郡]$/u;
/* "Saint Lucia" also answers to "st lucia", and the other way round. */
function saintForms(key) {
  const swap = { saint: 'st', st: 'saint', sainte: 'ste', ste: 'sainte', mount: 'mt', mt: 'mount', fort: 'ft', ft: 'fort' };
  const words = key.split(' ');
  return words.flatMap((w, i) => (swap[w] ? [[...words.slice(0, i), swap[w], ...words.slice(i + 1)].join(' ')] : []));
}
/* Other names: the translations (Catalan, Dutch, French, German, Italian, Portuguese, Spanish), and from GeoNames,
   which lists every known name without saying its language, only forms that look like real names: names in the
   Arabic, Chinese/Japanese/Korean and Cyrillic scripts for larger places and the countries that write them, and for
   holiday resorts, capitalised Latin spellings (Kardamena for Kardámaina). */
function otherNames(p) {
  const known = p.holiday || p.fcode === 'PPLC';
  const limits = {
    latin: known ? 3 : 0,
    arabic: KURDISH_COUNTRIES.has(p.cc) && p.pop >= 20000 ? 5 : known || (ARABIC_SCRIPT_COUNTRIES.has(p.cc) && p.pop >= 20000) ? 3 : 0,
    cjk: known || (CJK_COUNTRIES.has(p.cc) && p.pop >= 50000) ? 2 : 0,
    cyrillic: CYRILLIC_COUNTRIES.has(p.cc) && p.pop >= 50000 ? 2 : known ? 1 : 0
  };
  const manual = MANUAL_NAMES[`${p.name}:${p.cc}`] || [];
  const count = { latin: 0, arabic: 0, cjk: 0, cyrillic: 0 }, out = [...manual, ...p.translated.filter(t => !ADMIN_WORDS.test(destText(t)))];
  const seen = new Set([p.name, ...out].map(destText));
  /* Shortest first, so a short form ("Rio") wins over spelling variants; Cyrillic forms that read like the Latin
     name first of all. */
  const latinKeys = new Set([p.name, ...p.translated, ...manual].map(destText)), latinStarts = [...latinKeys].map(k => k.slice(0, 3));
  const like = s => { if (!CYRILLIC.test(s)) return 2; const t = cyrLatin(s); return latinKeys.has(t) ? 0 : latinStarts.includes(t.slice(0, 3)) ? 1 : 2; };
  const candidates = [...p.alts].map(a => a.trim()).sort((a, b) => like(a) - like(b) || a.length - b.length);
  for (const s of candidates) {
    const k = destText(s);
    if (!k || seen.has(k) || s.length > 32 || /\d/.test(s) || /^[A-Z]{2,4}$/.test(s) || s.split(/\s+/).length > 4 || ADMIN_WORDS.test(k)) continue;
    const latin = LATIN.test(s), arabic = ARABIC.test(s);
    const kind = latin ? (/^\p{Lu}/u.test(s) ? 'latin' : '') : arabic && !/[a-z]/i.test(s) ? 'arabic' : CJK.test(s) ? 'cjk' : CYRILLIC.test(s) ? 'cyrillic' : '';
    if (!kind || count[kind] >= limits[kind]) continue;
    count[kind]++; seen.add(k); out.push(s);
  }
  return out;
}
/* The first key is the name itself in destText form, written out (after "=") only when it is not simply the
   lower-case name. A key that cuts the name short inside a word ("lond") adds nothing, as every start of the name is
   searched already; a short form ending on a whole word is kept ("Rio" for Rio de Janeiro), so typing it exactly
   counts as a whole-name match and Rio de Janeiro comes before a village called Rio. */
const clean = s => String(s).replace(/[\t\n|]/g, ' ').replace(/\s+/g, ' ').trim();
function keyField(name, extra = []) {
  const primary = destText(name), out = [], seen = new Set([primary]);
  const add = k => { k = clean(k); if (k && !seen.has(k)) { seen.add(k); out.push(k); } };
  for (const k of saintForms(primary)) add(k);
  for (const e of extra) {
    const k = destText(e);
    if (k && !(primary.startsWith(k) && k.length < primary.length && primary[k.length] !== ' ')) add(k);
    for (const s of saintForms(k)) add(s);
  }
  return [...(primary !== name.toLowerCase() ? ['=' + clean(primary)] : []), ...out].join('|');
}

/* ---------- Write ---------- */
const regionUse = new Map();
for (const p of kept) if (p.region) regionUse.set(clean(p.region), (regionUse.get(clean(p.region)) || 0) + 1);
const regionList = [...regionUse.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([r]) => r).filter(Boolean);
const regionId = new Map(regionList.map((r, i) => [r, i.toString(36)]));
const placeLine = (p, extra) => [clean(p.name), p.cc, p.region ? regionId.get(clean(p.region)) ?? '' : '', p.rank, keyField(p.name, extra)].join('\t');

const today = new Date().toISOString().slice(0, 10);
const head = `AIVA-DESTINATIONS\t1\t${today}\tGeoNames (CC BY 4.0) via i18n-cities 1.3.0 and cities-with-1000 1.0.4 · i18n-iso-countries 7.14.0 (MIT) · Aiva holiday areas`;
const core = [head, '#regions', ...regionList, '#countries'];
for (const c of [...countries].sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name))) core.push([c.cc, c.rank, clean(c.name), keyField(c.name, c.extra)].join('\t'));
core.push('#areas');
for (const [name, cc, parent, kind, other] of AREAS) core.push([clean(name), cc, clean(parent), areaRank(name, kind), kind, keyField(name, other ? other.split('|') : [])].join('\t'));
/* Towns: one line per spelling (its name, "St"/"Saint" forms and translations), in alphabetical order of that
   spelling, cut into slices of about SLICE_BYTES. A slice never splits a run of the same spelling, and world.txt
   lists where each slice starts (the shortest start that still sorts after the previous slice). */
const townLines = [];
for (const p of kept) {
  if (p.core) continue;
  const own = destText(p.name);
  const spellings = new Set([own, ...saintForms(own), ...p.translated.map(destText).filter(k => k && !ADMIN_WORDS.test(k))]);
  for (const k of spellings) {
    const ck = clean(k);
    if (ck) townLines.push([ck, [clean(p.name), p.cc, p.region ? regionId.get(clean(p.region)) ?? '' : '', p.rank, ck === p.name.toLowerCase() ? '' : '=' + ck].join('\t')]);
  }
}
townLines.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
const slices = [], starts = [];
for (let i = 0; i < townLines.length;) {
  const lines = [];
  let bytes = 0;
  while (i < townLines.length && (bytes < SLICE_BYTES || townLines[i][0] === townLines[i - 1][0])) { lines.push(townLines[i][1]); bytes += townLines[i][1].length + 1; i++; }
  const first = townLines[i - lines.length][0], prev = slices.length ? townLines[i - lines.length - 1][0] : '';
  let start = '';
  for (let n = 1; n <= first.length; n++) { start = first.slice(0, n); if (!prev || start > prev) break; }
  slices.push(lines); starts.push(slices.length === 1 ? '' : start);
}
core.push(`#towns\t${starts.join('|')}`);
core.push('#places');
for (const p of kept) if (p.core) core.push(placeLine(p, otherNames(p)));
const shards = new Map(slices.map((lines, i) => [String(i), [head, '#places', ...lines]]));
if (existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true });
mkdirSync(OUT_DIR, { recursive: true });
const coreText = core.join('\n') + '\n';
writeFileSync(join(OUT_DIR, 'world.txt'), coreText);
let townsBytes = 0, townsGz = 0, biggest = 0;
for (const [s, lines] of shards) {
  const text = lines.join('\n') + '\n';
  writeFileSync(join(OUT_DIR, `towns-${s}.txt`), text);
  const gz = gzipSync(text, { level: 9 }).length;
  townsBytes += text.length; townsGz += gz; biggest = Math.max(biggest, gz);
}

/* ---------- Report ---------- */
const kb = n => `${(n / 1024).toFixed(0)} KB`;
const index = parseDestinations(coreText);
const corePlaces = index.size - countries.length - AREAS.length;
console.log(`world.txt: ${kb(coreText.length)} (gzip ${kb(gzipSync(coreText, { level: 9 }).length)}), ${countries.length} countries, ${AREAS.length} areas, `
  + `${corePlaces} places, ${index.altKeys.length} other names, ${regionList.length} regions`);
console.log(`towns: ${shards.size} files, ${kept.length - corePlaces} towns, ${kb(townsBytes)} (gzip ${kb(townsGz)}, largest ${kb(biggest)})`);
if (missing.length) console.log(`Holiday places not found in GeoNames (${missing.length}): ${missing.join(', ')}`);
const local = async url => { try { return new Response(readFileSync(join(OUT_DIR, new URL(url).pathname.split('/').pop()), 'utf8')); } catch { return new Response('', { status: 404 }); } };
for (const q of ['Rio de Janeiro', 'Sao Paulo', 'R', 'Rio', 'Tenerife', 'Brasil', 'York', 'Londres', 'هەولێر', 'Kardamena', 'Paraty', 'Jericoacoara', 'Arraial do Cabo', 'Saint Ives', 'Kaly']) {
  const extra = await loadTowns(q, local);
  console.log(`  ${q} → ${searchDestinations([index, ...extra], q, { limit: 5 }).map(r => `${r.name} (${r.sub})`).join('; ')}`);
}
