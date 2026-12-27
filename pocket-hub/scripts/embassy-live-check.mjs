/* Asks a deployed app for real embassy contacts and prints how many offices and phone numbers come back (no fixed expectations: open data changes).
   Usage: node scripts/embassy-live-check.mjs <app URL>. Fails only when neither live source answers for any pair. */
import { readFileSync } from 'node:fs';
const U = process.argv[2].replace(/\/$/, ''), PAIRS = ['IQ-GB', 'IQ-DE', 'IQ-TR', 'IR-GB', 'GB-ES', 'GB-IQ', 'US-FR', 'IN-AE', 'NG-GB', 'BR-PT', 'PL-GB', 'PH-SA'];
let answered = 0;
for (const pair of PAIRS) {
  const [nat, host] = pair.split('-'), rows = JSON.parse(readFileSync(new URL(`../public/embassies/${nat}.json`, import.meta.url), 'utf8')).missions[host] || [];
  try {
    const r = await fetch(`${U}/api/emergency/embassies?nat=${nat}&in=${host}&q=${rows.map((m) => m[7]).filter(Boolean).join(',')}`, { signal: AbortSignal.timeout(60000) }), d = await r.json();
    if (d.live?.osm || d.live?.wikidata) answered++;
    const n = (l, k) => (l || []).filter((m) => m[k]).length;
    console.log(`EMBASSY ${pair} HTTP ${r.status} saved=${rows.length} osm=${d.live?.osm ? `${d.osm.length} phone=${n(d.osm, 'phone')} email=${n(d.osm, 'email')} web=${n(d.osm, 'web')}` : 'down'} wikidata=${d.live?.wikidata ? `${d.wikidata.length} phone=${n(d.wikidata, 'phone')} email=${n(d.wikidata, 'email')} closed=${n(d.wikidata, 'closed')}` : 'none'} :: ${(d.osm || []).slice(0, 3).map((m) => `${m.name} ${m.phone}`).join(' | ')}`);
  } catch (e) { console.log(`EMBASSY ${pair} ERROR ${e.message}`); }
}
if (!answered) { console.error('No live embassy source answered'); process.exit(1); }
