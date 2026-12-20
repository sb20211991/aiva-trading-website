#!/usr/bin/env node
/* Local Aiva Pay server for end-to-end checks in a real browser.
   Serves the website files and runs the real /api handlers (functions/_lib) against an in-memory SQLite (D1-compatible)
   database. No payment provider is configured, so no real payment can ever be made from here.
   Usage: node scripts/aiva-pay-local-server.mjs [port]
   The merchant admin key is MERCHANT_ADMIN_KEY from the environment, or the local default printed on start. */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pay = await import(pathToFileURL(path.join(root, 'functions/_lib/aiva-pay.js')).href);
const commerce = await import(pathToFileURL(path.join(root, 'functions/_lib/commerce.js')).href);

function d1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) })
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => {
    db.exec('BEGIN');
    try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  } };
}

const ADMIN = process.env.MERCHANT_ADMIN_KEY || 'local-merchant-admin-key-000001';
const env = { ORDERS_DB: d1(), MERCHANT_ADMIN_KEY: ADMIN };
const routes = {
  '/api/pay-methods': pay.handlePayMethods,
  '/api/pay-checkout': pay.handlePayCheckout,
  '/api/pay-status': pay.handlePayStatus,
  '/api/pay-request': pay.handlePayRequest,
  '/api/pay-crypto-quote': pay.handleCryptoQuote,
  '/api/pay-refund': (r, e) => pay.handlePayRefund(r, e, commerce.handleCreateRefund),
  '/api/admin-pay-setup': pay.handleAdminPaySetup,
  '/api/admin-pay-requests': pay.handleAdminPayRequests,
  '/api/admin-bank-transfer': pay.handleAdminBankTransfer,
  '/api/admin-orders': commerce.handleAdminOrders
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.json': 'application/json', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const handler = routes[url.pathname];
    if (handler) {
      const headers = Object.entries(req.headers).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, String(v)]]));
      const init = { method: req.method, headers };
      if (!['GET', 'HEAD'].includes(req.method)) { init.body = Readable.toWeb(req); init.duplex = 'half'; }
      const r = await handler(new Request(url, init), env);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    if (url.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"error":"Not available locally."}'); return; }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    else if (!path.extname(rel)) rel += '.html'; // Cloudflare Pages serves /pay from pay.html
    const file = path.resolve(root, '.' + rel);
    if (!file.startsWith(root + path.sep) || /[\\/](\.git|scripts|functions|deploy)[\\/]/.test(file)) { res.writeHead(403); res.end(); return; }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (e) {
    if (!res.headersSent) { res.writeHead(e.code === 'ENOENT' ? 404 : 500); }
    res.end();
  }
});
server.listen(Number(process.argv[2]) || 8788, '127.0.0.1', () => {
  console.log(`Aiva Pay local server on http://127.0.0.1:${server.address().port} (merchant key: ${ADMIN === 'local-merchant-admin-key-000001' ? ADMIN : 'from MERCHANT_ADMIN_KEY'})`);
});
