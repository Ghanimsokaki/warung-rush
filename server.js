#!/usr/bin/env node
// Warung Rush server: serves the game and a shared public leaderboard.
// Zero dependencies — just `node server.js` (or `npm start`).
//
//   GET  /api/scores          -> { scores: [...top 50] }
//   POST /api/scores          -> body { name, served, coins, combo, day }
//                                returns { id, rank, total, scores }
//
// Scores are kept in data/leaderboard.json (override with DATA_FILE).
// Environment: PORT (default 8080), HOST (default 0.0.0.0), DATA_FILE.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const DATA_FILE = process.env.DATA_FILE || path.join(ROOT, 'data', 'leaderboard.json');
const KEEP = 200; // entries stored
const SHOW = 50; // entries returned
const ROUND_SECONDS = 90;
const MAX_SERVED = 150; // more than anyone can plausibly serve in one 90s round
const POST_COOLDOWN_MS = 10_000; // per IP; a round takes ~95s anyway

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
// Only these are served; everything else (server.js, data/, .git, …) is 404.
const PUBLIC = [/^\/index\.html$/, /^\/css\/[\w.-]+\.css$/, /^\/js\/[\w.-]+\.js$/, /^\/assets\/[\w./-]+$/];

// ---------------------------------------------------------------- storage
let scores = load();
let writing = Promise.resolve();

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return Array.isArray(data.scores) ? data.scores : [];
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('Could not read', DATA_FILE, '-', err.message);
    return [];
  }
}

function save() {
  // Serialize writes and replace the file atomically.
  const snapshot = JSON.stringify({ scores }, null, 1);
  writing = writing.then(async () => {
    await fs.promises.mkdir(path.dirname(DATA_FILE), { recursive: true });
    const tmp = DATA_FILE + '.' + process.pid + '.tmp';
    await fs.promises.writeFile(tmp, snapshot);
    await fs.promises.rename(tmp, DATA_FILE);
  }).catch((err) => console.error('Saving leaderboard failed:', err.message));
  return writing;
}

const rankSort = (a, b) => b.served - a.served || b.coins - a.coins || a.date - b.date;

// ---------------------------------------------------------------- validation
function cleanName(s) {
  if (typeof s !== 'string') return '';
  return s
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
}

function int(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max ? v : null;
}

function validate(body) {
  if (!body || typeof body !== 'object') return { error: 'Invalid body' };
  const name = cleanName(body.name);
  if (!name) return { error: 'Name is required' };
  const served = int(body.served, 1, MAX_SERVED);
  if (served == null) return { error: 'Invalid customers served' };
  const coins = int(body.coins, 0, 100_000);
  if (coins == null) return { error: 'Invalid coins' };
  const combo = int(body.combo == null ? 0 : body.combo, 0, served);
  if (combo == null) return { error: 'Invalid combo' };
  const day = int(body.day == null ? 1 : body.day, 1, 1_000_000);
  if (day == null) return { error: 'Invalid day' };
  return { entry: { name, served, coins, combo, day } };
}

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
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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

const lastPost = new Map();
function clientIp(req) {
  // Only trust X-Forwarded-For when explicitly told we're behind a proxy.
  if (process.env.TRUST_PROXY) {
    const fwd = req.headers['x-forwarded-for'];
    if (fwd) return String(fwd).split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}
setInterval(() => {
  const cutoff = Date.now() - POST_COOLDOWN_MS;
  for (const [ip, t] of lastPost) if (t < cutoff) lastPost.delete(ip);
}, 60_000).unref();

// ---------------------------------------------------------------- routes
async function api(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return send(res, 204, '');
  if (req.method === 'GET') return send(res, 200, { scores: scores.slice(0, SHOW), total: scores.length, roundSeconds: ROUND_SECONDS });
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });

  const ip = clientIp(req);
  const now = Date.now();
  if (now - (lastPost.get(ip) || 0) < POST_COOLDOWN_MS) return send(res, 429, { error: 'Slow down — one round at a time!' });

  let body;
  try { body = await readJson(req); } catch (err) { return send(res, err.status || 400, { error: err.message }); }
  const { entry, error } = validate(body);
  if (error) return send(res, 400, { error });

  lastPost.set(ip, now);
  const rec = { id: crypto.randomUUID(), ...entry, date: now };
  scores.push(rec);
  scores.sort(rankSort);
  const total = scores.length;
  const pos = scores.indexOf(rec);
  scores = scores.slice(0, KEEP);
  await save();
  send(res, 201, { id: rec.id, rank: pos >= 0 && pos < KEEP ? pos + 1 : null, total, scores: scores.slice(0, SHOW) });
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
  if (url === '/api/scores' || url.startsWith('/api/scores?')) {
    api(req, res).catch((err) => {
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
    console.log(`   Leaderboard file: ${DATA_FILE}`);
  });
}

module.exports = { server, validate, cleanName };
