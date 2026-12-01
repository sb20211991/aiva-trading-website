/* Indexable pages for search engines: /esim, /esim/{country}, /currency, /currency/{code}, /sitemap.xml.
   Server-rendered from the same live sources as the app (no invented prices); each page links into the app. */
import { COUNTRIES, countryName, slugOf, countryFromSlug, packagesFor, PROVIDERS, fmtData } from './esim.js';
import { ratesFor, currencyName } from './finance.js';
import { cached } from './emergency.js';

export const SITE = 'https://app.aivatrading.uk';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n);
const POPULAR = ['TR', 'US', 'GB', 'FR', 'ES', 'IT', 'DE', 'AE', 'SA', 'IQ', 'CN', 'JP', 'TH', 'EG', 'IN', 'GR', 'PT', 'NL', 'CA', 'AU', 'MX', 'ID', 'MA', 'QA'];
const TOP_FX = ['USD', 'EUR', 'GBP', 'CNY', 'JPY', 'AED', 'SAR', 'TRY', 'IQD', 'INR', 'CHF', 'CAD', 'AUD', 'EGP', 'PKR', 'QAR', 'KWD', 'JOD'];

export function page({ title, description, path, body, jsonld = [] }) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${SITE}${path}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${SITE}${path}"><meta property="og:type" content="website"><meta property="og:site_name" content="Aiva">
<meta name="theme-color" content="#0d1730"><link rel="icon" href="/icon-192.png"><link rel="manifest" href="/manifest.webmanifest">
${jsonld.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`).join('')}
<style>body{margin:0;font-family:Inter,ui-sans-serif,-apple-system,"Segoe UI",sans-serif;color:#19233a;background:#f4f6fa}header{background:#0c1530;color:#fff;padding:14px 18px}header a{color:#f9d388;text-decoration:none;font-weight:800}
main{max-width:920px;margin:auto;padding:18px}h1{font-size:28px;letter-spacing:-.5px}.card{background:#fff;border:1px solid #e8ebf0;border-radius:16px;padding:16px;margin:14px 0}
.btn{display:inline-block;background:#e8bc68;color:#1b2944;border-radius:11px;padding:12px 16px;font-weight:800;text-decoration:none}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #eef1f5;text-align:left}
.links a{display:inline-block;margin:4px 8px 4px 0;color:#23365c}.mini{color:#627089;font-size:13px}footer{color:#627089;font-size:12px;text-align:center;padding:30px}</style></head>
<body><header><a href="/">Aiva</a> · <a href="/esim">eSIM</a> · <a href="/currency">Currencies</a></header><main>${body}</main>
<footer>© Aiva Trading Limited · <a href="https://aivatrading.uk">aivatrading.uk</a> · Prices and rates are indicative and shown with their source.</footer></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}
const crumbs = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) });

export async function esimPage(request, env, fetcher = fetch) {
  const slug = new URL(request.url).pathname.replace(/^\/esim\/?/, '').replace(/\/$/, '');
  if (!slug) {
    const list = COUNTRIES.map((c) => [countryName(c), slugOf(c)]).sort((a, b) => a[0].localeCompare(b[0]));
    return page({ title: 'Travel eSIM for 200+ countries – compare data plans | Aiva', description: 'Compare travel eSIM data plans for over 200 destinations from leading providers and install with a QR code before you fly.', path: '/esim',
      body: `<h1>Travel eSIMs for ${COUNTRIES.length} destinations</h1><p>Choose where you are going to compare local, regional and global eSIM data plans. Prices come live from the providers Aiva works with.</p><p><a class="btn" href="/#esim">Open Aiva eSIM</a></p>
        <div class="card"><h2>Popular destinations</h2><div class="links">${POPULAR.map((c) => `<a href="/esim/${slugOf(c)}">eSIM ${esc(countryName(c))}</a>`).join('')}</div></div>
        <div class="card"><h2>All destinations</h2><div class="links">${list.map(([n, s]) => `<a href="/esim/${s}">${esc(n)}</a>`).join('')}</div></div>`,
      jsonld: [crumbs([['Aiva', '/'], ['eSIM', '/esim']])] });
  }
  const cc = countryFromSlug(slug);
  if (!cc) return new Response('Not found', { status: 404 });
  if (slug !== slugOf(cc)) return Response.redirect(`${SITE}/esim/${slugOf(cc)}`, 301);
  const name = countryName(cc);
  let d = null; try { d = await packagesFor(env, { country: cc }, fetcher); } catch {}
  const local = (d?.packages || []).filter((p) => p.scope === 'local').slice(0, 12);
  const offers = local.length ? { '@context': 'https://schema.org', '@type': 'Product', name: `eSIM for ${name}`, description: `Mobile data eSIM plans for ${name}`, brand: { '@type': 'Brand', name: 'Aiva' },
    offers: { '@type': 'AggregateOffer', priceCurrency: 'GBP', lowPrice: Math.min(...local.map((p) => p.price.amount)).toFixed(2), highPrice: Math.max(...local.map((p) => p.price.amount)).toFixed(2), offerCount: local.length, url: `${SITE}/esim/${slug}` } } : null;
  const table = local.length ? `<table><tr><th>Data</th><th>Valid for</th><th>Provider</th><th>Price</th></tr>${local.map((p) => `<tr><td>${esc(p.unlimited ? 'Unlimited' : fmtData(p.dataMB))}</td><td>${p.days} days</td><td>${esc(PROVIDERS.find((x) => x.id === p.provider)?.name)}</td><td><b>${gbp(p.price.amount)}</b></td></tr>`).join('')}</table><p class="mini">Live prices, ${new Date(d.updated).toUTCString()}.</p>`
    : `<p>Live plan prices for ${esc(name)} are shown in the app. Aiva compares ${PROVIDERS.map((p) => esc(p.name)).join(', ')}.</p>`;
  return page({ title: `eSIM for ${name} – data plans from ${local.length ? gbp(Math.min(...local.map((p) => p.price.amount))) : 'leading providers'} | Aiva`,
    description: `Stay online in ${name} without roaming charges. Compare ${name} eSIM data plans, buy in Aiva and install with a QR code before you travel.`, path: `/esim/${slug}`,
    body: `<h1>eSIM for ${esc(name)}</h1><p>Mobile data for your trip to ${esc(name)}, installed on your phone before you leave: no physical SIM and no roaming bill.</p><p><a class="btn" href="/?esim=${cc}#esim">Compare ${esc(name)} eSIMs in Aiva</a></p>
      <div class="card"><h2>${esc(name)} data plans</h2>${table}</div>
      <div class="card"><h2>How it works</h2><ol><li>Check your phone supports eSIM: dial *#06# and look for an EID.</li><li>Choose a plan for ${esc(name)} and pay securely.</li><li>Scan the QR code before you fly; the plan starts as described by the provider.</li></ol></div>
      <div class="card"><h2>More destinations</h2><div class="links">${POPULAR.filter((c) => c !== cc).map((c) => `<a href="/esim/${slugOf(c)}">eSIM ${esc(countryName(c))}</a>`).join('')}</div></div>`,
    jsonld: [crumbs([['Aiva', '/'], ['eSIM', '/esim'], [name, `/esim/${slug}`]]), ...(offers ? [offers] : [])] });
}

export async function currencyPage(request, env, fetcher = fetch) {
  const code = new URL(request.url).pathname.replace(/^\/currency\/?/, '').replace(/\/$/, '');
  let g; try { g = await cached('aiva-fx-v3-GBP', 60, () => ratesFor('GBP', fetcher)); } catch { return new Response('Rates are unavailable right now', { status: 503 }); }
  const fiat = Object.keys(g.rates).filter((c) => (g.kinds?.[c] || 'fiat') === 'fiat');
  if (!code) {
    return page({ title: `Live exchange rates for ${fiat.length} currencies | Aiva Finance`, description: `Live mid-market exchange rates for ${fiat.length} world currencies, gold and silver, updated every few minutes.`, path: '/currency',
      body: `<h1>Live exchange rates</h1><p>${fiat.length} world currencies against the British pound, from live Coinbase mid-market rates and European Central Bank reference rates.</p><p><a class="btn" href="/#finance">Open the converter</a></p>
        <div class="card"><div class="links">${fiat.sort().map((c) => `<a href="/currency/${c.toLowerCase()}">${c} – ${esc(currencyName(c))}</a>`).join('')}</div></div>`,
      jsonld: [crumbs([['Aiva', '/'], ['Currencies', '/currency']])] });
  }
  const C = code.toUpperCase();
  if (!/^[A-Za-z]{3}$/.test(code) || !fiat.includes(C)) return new Response('Not found', { status: 404 });
  if (code !== code.toLowerCase()) return Response.redirect(`${SITE}/currency/${code.toLowerCase()}`, 301);
  const name = currencyName(C), per = (x) => g.rates[x] / g.rates[C]; /* units of x per 1 C */
  const rows = TOP_FX.filter((x) => x !== C && g.rates[x]).map((x) => `<tr><td>1 ${C} =</td><td><b>${per(x).toLocaleString('en-GB', { maximumFractionDigits: 6 })} ${x}</b></td><td class="mini">${esc(currencyName(x))}</td><td><a href="/currency/${x.toLowerCase()}">1 ${x} = ${(1 / per(x)).toLocaleString('en-GB', { maximumFractionDigits: 6 })} ${C}</a></td></tr>`).join('');
  const when = g.live ? new Date(g.live).toUTCString() : g.date || g.updated || '';
  return page({ title: `${name} (${C}) exchange rate today – live ${C} to GBP, USD, EUR | Aiva`,
    description: `Live ${name} exchange rates: 1 ${C} = ${per('GBP').toLocaleString('en-GB', { maximumFractionDigits: 4 })} GBP and ${per('USD').toLocaleString('en-GB', { maximumFractionDigits: 4 })} USD. Convert ${C} with Aiva Finance.`, path: `/currency/${code}`,
    body: `<h1>${esc(name)} (${C}) exchange rate</h1><p>Live mid-market rates, ${esc(when)}. Indicative only: banks and exchange offices add a margin.</p><p><a class="btn" href="/#finance">Convert ${C} in Aiva</a></p>
      <div class="card"><table>${rows}</table><p class="mini">Sources: Coinbase live mid-market rates; European Central Bank reference rates via Frankfurter; ExchangeRate-API for currencies the others do not publish.</p></div>
      <div class="card"><h2>Other currencies</h2><div class="links">${TOP_FX.filter((x) => x !== C).map((x) => `<a href="/currency/${x.toLowerCase()}">${x} – ${esc(currencyName(x))}</a>`).join('')}</div></div>`,
    jsonld: [crumbs([['Aiva', '/'], ['Currencies', '/currency'], [C, `/currency/${code}`]]), { '@context': 'https://schema.org', '@type': 'ExchangeRateSpecification', currency: C, currentExchangeRate: { '@type': 'UnitPriceSpecification', price: per('GBP').toFixed(6), priceCurrency: 'GBP' } }] });
}

export async function sitemap(env, fetcher = fetch) {
  let fiat = TOP_FX;
  try { const g = await cached('aiva-fx-v3-GBP', 60, () => ratesFor('GBP', fetcher)); fiat = Object.keys(g.rates).filter((c) => (g.kinds?.[c] || 'fiat') === 'fiat'); } catch {}
  const urls = ['/', '/esim', '/currency', ...COUNTRIES.map((c) => `/esim/${slugOf(c)}`), ...fiat.map((c) => `/currency/${c.toLowerCase()}`)];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${SITE}${u}</loc><changefreq>${u.startsWith('/currency/') ? 'hourly' : 'daily'}</changefreq></url>`).join('')}</urlset>`, { headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'public, max-age=3600' } });
}
