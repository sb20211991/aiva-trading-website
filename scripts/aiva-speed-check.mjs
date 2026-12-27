/* Times real spoken-mode replies from deployed assistants. Usage: node scripts/aiva-speed-check.mjs <base URL>...
   Prints the time to the response headers, to the first words and to the end, with the server's own timings. */
const ASK = [
  ['en', 'easy', 'Hi, how are you today?'],
  ['en', 'hard', 'Why do central banks raise interest rates when inflation is high, and what are the risks?'],
  ['ckb', 'easy', 'سڵاو، چۆنی؟ ئەمڕۆ چی دەکەیت؟'],
  ['ckb', 'hard', 'بۆچی نرخی زێڕ بەرز دەبێتەوە کاتێک ئابووری خراپ دەبێت؟'],
  ['ku', 'Kurmanji', 'Silav, tu çawa yî? Paytexta Fransayê kîjan e?'],
  ['fa', 'Persian', 'سلام، حالت چطوره؟ پایتخت فرانسه کجاست؟'],
  ['ar', 'Iraqi', 'شلونك؟ شنو أحسن وقت أسافر لأربيل؟'],
  ['ar', 'Egyptian', 'إزيك؟ عايز أعرف عاصمة فرنسا إيه؟'],
  ['ar', 'Moroccan', 'لاباس عليك؟ شنو هي العاصمة ديال فرنسا؟']
];
for (const base of process.argv.slice(2)) for (const [lang, kind, q] of ASK) {
  const t = Date.now(), ms = () => Date.now() - t;
  try {
    const r = await fetch(base.replace(/\/$/, '') + '/api/aiva-ai', { method: 'POST', signal: AbortSignal.timeout(60000),
      headers: { 'Content-Type': 'application/json', Origin: new URL(base).origin }, body: JSON.stringify({ messages: [{ role: 'user', content: q }], lang, voice: true, mode: 'auto' }) });
    const head = ms(); let first = 0, text = '', buf = '', done = {}; const dec = new TextDecoder();
    for await (const c of r.body) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const l = buf.slice(0, i).replace(/^data: /, ''); buf = buf.slice(i + 2); let e; try { e = JSON.parse(l); } catch { continue; } if (e.delta) { first ||= ms(); text += e.delta; } if (e.done) done = e; } }
    console.log(`SPEED ${new URL(base).hostname} ${lang}/${kind} HTTP ${r.status} headers=${head} first=${first} end=${ms()} reason=${done.reason || '-'} [${r.headers.get('server-timing')}] ${text.replace(/\s+/g, ' ').slice(0, 170)}`);
  } catch (e) { console.log(`SPEED ${base} ${lang}/${kind} ERROR ${e.message} after ${ms()}`); }
}
