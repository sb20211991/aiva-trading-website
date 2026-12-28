/* Fills missing London phone numbers and emails in public/embassies/*.json from the UK government's London Diplomatic List
   (gov.uk "Foreign embassies in the UK", Open Government Licence v3). Run after enrich-embassies.mjs by .github/workflows/refresh-embassies.yml.
   Values are copied, never guessed, and an existing contact is never replaced. */
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toPhone } from './enrich-embassies.mjs';
import { cleanEmail } from '../functions/api/emergency/embassies.js';

const PAGE = 'https://www.gov.uk/government/publications/foreign-embassies-in-the-uk';
const plain = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f’'`]/g, '').replace(/&/g, ' and ').replace(/[^a-z]+/g, ' ').replace(/^ ?(the )?/, '').trim();
const ALIAS = { KP: ['democratic peoples republic of korea', 'north korea', 'korea democratic peoples republic of', 'korea dpr'], KR: ['korea', 'republic of korea', 'south korea', 'korea republic of'], VA: ['holy see', 'apostolic nunciature'], PS: ['palestine', 'state of palestine', 'palestinian mission'], TW: ['taiwan', 'taipei representative office in the uk', 'taipei representative office'],
  CD: ['congo democratic republic of the', 'democratic republic of the congo', 'congo democratic republic'], CG: ['congo', 'congo republic of the', 'republic of the congo'], CI: ['cote divoire', 'ivory coast'], CZ: ['czech republic', 'czechia'], MM: ['myanmar', 'burma'], TL: ['timor leste', 'east timor'], TR: ['turkey', 'turkiye'],
  LC: ['saint lucia', 'st lucia'], KN: ['saint christopher and nevis', 'saint kitts and nevis', 'st kitts and nevis', 'st christopher and nevis'], VC: ['saint vincent and the grenadines', 'st vincent and the grenadines'], US: ['united states of america', 'united states'], SZ: ['eswatini', 'swaziland'], MK: ['north macedonia', 'macedonia'], RU: ['russia', 'russian federation'], SY: ['syria', 'syrian arab republic'], CV: ['cape verde', 'cabo verde'], GM: ['gambia'], BS: ['bahamas'], GN: ['guinea', 'republic of guinea'] };
export function headings(codes) {
  const en = new Intl.DisplayNames(['en'], { type: 'region' }), map = new Map();
  for (const c of codes) for (const n of [plain(en.of(c)), ...(ALIAS[c] || [])]) if (n) map.set(n, c);
  return map;
}
export const odtText = (xml) => xml.replace(/<text:(line-break|tab)[^>]*\/>/g, (m, k) => (k === 'tab' ? ' ' : '\n')).replace(/<text:s\b[^>]*\/>/g, ' ').replace(/<\/text:(p|h)>/g, '\n').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\u00a0/g, ' ');
const CONSULAR = /consular|consulate/i, OTHER = /defen[cs]e|military|commercial|trade|cultur|educat|police|press|tourism|medical|attach|residence|economic|maritime|fax/i;
/* The office's own contacts come first, then blocks headed "Consular Section", "Defence Attaché's Office" and so on. */
export function contacts(lines) {
  const out = { main: { phone: '', email: '' }, consular: { phone: '', email: '' } }; let block = 'main';
  for (const raw of lines) {
    const line = raw.trim(); if (!line) continue;
    const mail = line.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0], num = line.match(/(?:\+\s?44|\(?0)[\d\s()-]{8,}\d/)?.[0];
    if (/^(his|her) excellency|chargé|ambassador|high commissioner \(|^(mr|mrs|ms|miss|dr)\b/i.test(line)) { block = 'staff'; continue; }
    if (!mail && !num) { if (OTHER.test(line)) block = 'other'; else if (CONSULAR.test(line)) block = 'consular'; continue; }
    const to = /consular|passport/i.test(line) ? 'consular' : /visa|defen[cs]e|commerc|press|trade/i.test(line) ? '' : block, box = out[to]; if (!box) continue;
    if (num && !/^\W*f(ax)?\b|fax/i.test(line.slice(0, line.indexOf(num)))) box.phone ||= toPhone(num, 'GB');
    if (mail && !/^(dcm|charge|postmaster|webmaster|paoffice|press)/i.test(mail)) box.email ||= cleanEmail(mail);
  }
  return out;
}
/* Shown in the app as the listed hours, so nobody travels to a closed door. */
export const notice = (lines, when) => { const top = lines.filter((l) => l.trim()).slice(0, 3).join(' '); return /temporarily closed/i.test(top) ? `Temporarily closed (UK government list, ${when})` : /non-?\s?resident/i.test(top) ? `No office in the UK, served from another country (UK government list, ${when})` : ''; };
export function parse(text, codes) {
  const map = headings(codes), found = {}; let cur = '';
  for (const line of text.split('\n')) {
    const t = line.trim(), c = t && t === t.toUpperCase() && !/\d|@/.test(t) ? map.get(plain(t)) : '';
    if (c) { cur = found[c] ? '' : c; if (cur) found[cur] = []; continue; }
    if (cur) found[cur].push(line);
  }
  return found;
}

async function main() {
  const get = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'AivaPocketHub/1.1 (+https://app.aivatrading.uk; embassy contact refresh)' } }); if (!r.ok) throw new Error(u + ' HTTP ' + r.status); return r; };
  const url = (await (await get(PAGE)).text()).match(/https:\/\/assets\.publishing\.service\.gov\.uk\/[^"'\s]*DIPLOMATIC_LIST[^"'\s]*\.odt/i)?.[0]; if (!url) throw new Error('The London Diplomatic List was not found on gov.uk');
  const file = join(mkdtempSync(join(tmpdir(), 'ldl-')), 'list.odt'); writeFileSync(file, Buffer.from(await (await get(url)).arrayBuffer()));
  const text = odtText(execFileSync('unzip', ['-p', file, 'content.xml'], { maxBuffer: 1e8 }).toString('utf8'));
  const when = decodeURIComponent(url).match(/([A-Z][a-z]+|[A-Z]+)[_ -]+(20\d\d)/)?.slice(1).join(' ') || new Date().toISOString().slice(0, 10);
  const DIR = new URL('../public/embassies/', import.meta.url), codes = Object.keys(JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8')).nationalities), list = parse(text, codes);
  console.log(url, 'countries', Object.keys(list).length); if (Object.keys(list).length < 120) throw new Error('The list could not be read');
  const none = [];
  for (const c of codes) {
    const path = new URL(c + '.json', DIR), f = JSON.parse(readFileSync(path, 'utf8')), rows = (f.missions.GB || []).filter((r) => !/honorary/.test(r[0]) && (r[2] == null ? /london|^$/i.test(r[1]) : r[2] > 51.2 && r[2] < 51.8 && r[3] > -0.6 && r[3] < 0.4));
    const got = list[c] && contacts(list[c]), say = list[c] ? notice(list[c], when) : ''; let changed = false;
    for (const r of rows) if (say ? r[12] !== say : /UK government list/.test(r[12])) { r[12] = say; changed = true; console.log(`${c} ${r[0]} ${say || 'open again'}`); }
    for (const r of rows) { if (!got) break; const [a, b] = /consul/.test(r[0]) ? [got.consular, got.main] : [got.main, got.consular], phone = a.phone || b.phone, email = a.email || b.email;
      if (!(r[4] || r[11]) && phone) { r[4] = phone; changed = true; console.log(`${c} ${r[0]} phone ${phone}`); } if (!r[5] && email) { r[5] = email; changed = true; console.log(`${c} ${r[0]} email ${email}`); } }
    if (changed) writeFileSync(path, JSON.stringify(f));
    if (rows.some((r) => !(r[4] || r[11]))) none.push(`${c}: ${list[c] ? list[c].filter((l) => l.trim()).slice(0, 9).join(' | ') : 'not in the list'}`);
  }
  console.log('still without a phone:\n' + none.join('\n'));
}
if (process.argv[1]?.endsWith('uk-diplomatic-list.mjs')) await main();
