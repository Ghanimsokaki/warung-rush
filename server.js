#!/usr/bin/env node
// Warung Rush server: serves the game and a shared public leaderboard.
// Zero dependencies — just `node server.js` (or `npm start`).
//
//   GET  /api/scores          -> { scores: [...top 50] }  (one entry per account: its best day)
//   POST /api/scores          -> needs a login token; see lib/api-core.js
//   GET/POST /api/account     -> sign up, log in, cloud save
//
// Accounts and scores are kept in data/leaderboard.json (override with DATA_FILE).
// Environment: PORT (default 8080), HOST (default 0.0.0.0), DATA_FILE, AUTH_SECRET.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { validate, cleanName } = require('./lib/scores-core');
const { createApi } = require('./lib/api-core');
const { fileStore } = require('./lib/stores');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const DATA_FILE = process.env.DATA_FILE || path.join(ROOT, 'data', 'leaderboard.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
// Only these are served; everything else (server.js, data/, .git, …) is 404.
const PUBLIC = [/^\/index\.html$/, /^\/css\/[\w.-]+\.css$/, /^\/js\/[\w.-]+\.js$/, /^\/assets\/[\w./-]+$/];

// ---------------------------------------------------------------- storage
const store = fileStore(DATA_FILE);

/** A random signing key for login tokens, kept next to the data file. */
function loadSecret() {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  const file = path.join(path.dirname(DATA_FILE), 'secret.key');
  try { return fs.readFileSync(file, 'utf8').trim(); } catch (_) {}
  const s = crypto.randomBytes(32).toString('hex');
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, s, { mode: 0o600 }); } catch (err) { console.warn('Could not save', file, '-', err.message); }
  return s;
}
const apiCore = createApi(store, { secret: loadSecret() });

// ---------------------------------------------------------------- http helpers
function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': isBuf || typeof body === 'string' ? headers['Content-Type'] || 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(payload);
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function readJson(req, limit = 2048) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Body too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null')); } catch (_) { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function clientIp(req) {
  // Only trust X-Forwarded-For when explicitly told we're behind a proxy.
  if (process.env.TRUST_PROXY) {
    const fwd = req.headers['x-forwarded-for'];
    if (fwd) return String(fwd).split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

// ---------------------------------------------------------------- routes
async function api(route, req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return send(res, 204, '');
  let body = null;
  if (req.method === 'POST') {
    try { body = await readJson(req, route === 'account' ? 128 * 1024 : 4096); } catch (err) { return send(res, err.status || 400, { error: err.message }); }
  }
  const r = await apiCore[route](req.method, body, req.headers, clientIp(req));
  send(res, r.status, r.body, { 'Cache-Control': 'no-store' });
}

function staticFile(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (_) { return send(res, 400, 'Bad request'); }
  if (pathname === '/') pathname = '/index.html';
  if (pathname.includes('..') || !PUBLIC.some((re) => re.test(pathname))) return send(res, 404, 'Not found');
  const file = path.join(ROOT, pathname);
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    send(res, 200, req.method === 'HEAD' ? '' : buf, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
  });
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  const route = /^\/api\/(scores|account)(?:\?|$)/.exec(url);
  if (route) {
    api(route[1], req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) send(res, 500, { error: 'Server error' });
    });
  } else {
    staticFile(req, res);
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`🍜 Warung Rush is open at http://localhost:${PORT}`);
    console.log(`   Accounts & leaderboard file: ${DATA_FILE}`);
  });
}

module.exports = { server, validate, cleanName };
