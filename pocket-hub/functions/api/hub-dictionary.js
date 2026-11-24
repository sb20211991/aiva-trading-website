/* GET /api/hub-dictionary?word=<english word> -> {word, phonetic, meanings:[{partOfSpeech, definitions:[{definition, example}]}]}
   English dictionary inside Aiva Translate, from the free, keyless Free Dictionary API (Wiktionary content, CC BY-SA).
   Results are cached at the edge for a day. */
const API = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const json = (body, status = 200, cache = 'no-store') => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache }
});

export function shapeEntries(data) {
  const entries = Array.isArray(data) ? data : [];
  if (!entries.length) return null;
  const meanings = [];
  for (const e of entries) for (const m of e.meanings || []) {
    const defs = (m.definitions || []).slice(0, 3).map((d) => ({ definition: String(d.definition || ''), example: String(d.example || '') })).filter((d) => d.definition);
    if (defs.length) meanings.push({ partOfSpeech: String(m.partOfSpeech || ''), definitions: defs, synonyms: (m.synonyms || []).slice(0, 6) });
  }
  if (!meanings.length) return null;
  const phonetic = entries.map((e) => e.phonetic || (e.phonetics || []).find((p) => p.text)?.text).find(Boolean) || '';
  return { word: String(entries[0].word || ''), phonetic, meanings: meanings.slice(0, 6), source: 'Wiktionary via Free Dictionary API (CC BY-SA 3.0)' };
}

export async function onRequestGet({ request }, fetcher = fetch) {
  const word = (new URL(request.url).searchParams.get('word') || '').trim().toLowerCase();
  if (!/^[a-z][a-z' -]{0,47}$/.test(word)) return json({ error: 'Enter a single English word or short phrase.' }, 400);
  let res;
  try { res = await fetcher(API + encodeURIComponent(word), { signal: AbortSignal.timeout(10000), cf: { cacheTtl: 86400, cacheEverything: true } }); }
  catch { return json({ error: 'The dictionary is unreachable. Please try again.' }, 502); }
  if (res.status === 404) return json({ error: `No dictionary entry found for "${word}".`, notFound: true }, 404, 'public, max-age=3600');
  if (!res.ok) return json({ error: 'The dictionary is busy. Please try again shortly.' }, 502);
  let data;
  try { data = await res.json(); } catch { return json({ error: 'The dictionary returned an invalid reply.' }, 502); }
  const shaped = shapeEntries(data);
  return shaped ? json(shaped, 200, 'public, max-age=86400') : json({ error: `No dictionary entry found for "${word}".`, notFound: true }, 404);
}
