// Vercel serverless function: the public leaderboard.
//   GET  /api/scores  -> { scores: [...top 50], total }
//   POST /api/scores  -> { id, rank, total, scores }
//
// Two storage backends, picked from the environment:
//  * Vercel Blob (BLOB_READ_WRITE_TOKEN): set automatically when a Blob store is
//    connected to the project. Every score is one tiny blob whose pathname holds
//    its rank key plus the entry itself, so one `list` call reads the whole board.
//  * Upstash Redis over REST (KV_REST_API_URL / KV_REST_API_TOKEN or
//    UPSTASH_REDIS_REST_URL / _TOKEN), from the Vercel Marketplace. Used when set.
'use strict';

const crypto = require('crypto');
const { validate, rankSort, KEEP, SHOW, POST_COOLDOWN_MS } = require('../lib/scores-core');

const env = () => ({
  redisUrl: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL,
  redisToken: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN,
  blobToken: process.env.BLOB_READ_WRITE_TOKEN,
  key: process.env.LEADERBOARD_KEY || 'warung-rush:scores',
});

// ------------------------------------------------------------------ Upstash Redis
// Sorted-set score: served first, then coins (coins < 1e6 so they never overflow into served).
const zscore = (e) => e.served * 1e6 + Math.min(e.coins, 999_999);
const parse = (members) => (members || []).map((m) => { try { return JSON.parse(m); } catch (_) { return null; } }).filter(Boolean);

function redisStore({ redisUrl, redisToken, key }) {
  async function redis(commands) {
    const res = await fetch(redisUrl.replace(/\/$/, '') + '/pipeline', {
      method: 'POST',
      headers: { Authorization: `Bearer ${redisToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
    });
    if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
    const out = await res.json();
    return out.map((r) => {
      if (r.error) throw new Error(r.error);
      return r.result;
    });
  }
  return {
    name: 'redis',
    async top() {
      const [members, total] = await redis([['ZREVRANGE', key, 0, SHOW - 1], ['ZCARD', key]]);
      return { scores: parse(members), total };
    },
    async allow(ip) {
      const [ok] = await redis([['SET', `${key}:rl:${ip}`, '1', 'PX', POST_COOLDOWN_MS, 'NX']]);
      return ok === 'OK';
    },
    async add(rec) {
      const member = JSON.stringify(rec);
      const [, rank, , members, total] = await redis([
        ['ZADD', key, zscore(rec), member],
        ['ZREVRANK', key, member],
        ['ZREMRANGEBYRANK', key, 0, -(KEEP + 1)],
        ['ZREVRANGE', key, 0, SHOW - 1],
        ['ZCARD', key],
      ]);
      return { rank: rank != null && rank < KEEP ? rank + 1 : null, total, scores: parse(members) };
    },
  };
}

// ------------------------------------------------------------------ Vercel Blob
const PREFIX = 'warung-rush/scores/';
const pad = (n, w) => String(Math.max(0, n)).padStart(w, '0');

/** Lexicographic order of pathnames == leaderboard order. */
function blobPath(rec) {
  const json = Buffer.from(JSON.stringify(rec), 'utf8').toString('base64url');
  return `${PREFIX}${pad(999 - rec.served, 3)}-${pad(9_999_999 - Math.min(rec.coins, 9_999_999), 7)}-${pad(rec.date, 13)}-${json}.json`;
}

function fromPath(pathname) {
  if (!pathname.startsWith(PREFIX) || !pathname.endsWith('.json')) return null;
  const parts = pathname.slice(PREFIX.length, -5).split('-');
  if (parts.length < 4) return null;
  try {
    const rec = JSON.parse(Buffer.from(parts.slice(3).join('-'), 'base64url').toString('utf8'));
    return rec && typeof rec.served === 'number' ? rec : null;
  } catch (_) {
    return null;
  }
}

const recentPosts = new Map(); // best effort: per function instance
let boardCache = null; // { at, list }

function blobStore({ blobToken }) {
  const blob = require('@vercel/blob');
  const opts = { token: blobToken };

  async function readAll() {
    const out = [];
    let cursor;
    for (let page = 0; page < 5; page++) {
      const r = await blob.list({ ...opts, prefix: PREFIX, limit: 1000, cursor });
      for (const b of r.blobs) {
        const rec = fromPath(b.pathname);
        if (rec) out.push({ rec, url: b.url });
      }
      if (!r.hasMore) break;
      cursor = r.cursor;
    }
    out.sort((a, b) => rankSort(a.rec, b.rec));
    boardCache = { at: Date.now(), list: out };
    return out;
  }

  return {
    name: 'blob',
    async top() {
      const list = boardCache && Date.now() - boardCache.at < 10_000 ? boardCache.list : await readAll();
      return { scores: list.slice(0, SHOW).map((x) => x.rec), total: Math.min(list.length, KEEP) };
    },
    async allow(ip) {
      const now = Date.now();
      for (const [k, t] of recentPosts) if (now - t > POST_COOLDOWN_MS) recentPosts.delete(k);
      if (recentPosts.has(ip)) return false;
      recentPosts.set(ip, now);
      return true;
    },
    async add(rec) {
      const put = await blob.put(blobPath(rec), JSON.stringify(rec), {
        ...opts,
        access: 'public',
        addRandomSuffix: false,
        contentType: 'application/json',
      });
      let list = await readAll();
      if (!list.some((x) => x.rec.id === rec.id)) {
        list.push({ rec, url: put.url }); // listing can lag a moment behind the upload
        list.sort((a, b) => rankSort(a.rec, b.rec));
      }
      const extra = list.slice(KEEP);
      if (extra.length) {
        list = list.slice(0, KEEP);
        boardCache = { at: Date.now(), list };
        await blob.del(extra.map((x) => x.url), opts).catch((e) => console.warn('prune failed', e.message));
      }
      const i = list.findIndex((x) => x.rec.id === rec.id);
      return { rank: i >= 0 ? i + 1 : null, total: list.length, scores: list.slice(0, SHOW).map((x) => x.rec) };
    },
  };
}

// ------------------------------------------------------------------ HTTP
function send(res, status, body, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache || 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.end(status === 204 ? '' : JSON.stringify(body));
}

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || 'null') : req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 2048) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
}

function clientIp(req) {
  const h = req.headers;
  return String(h['x-real-ip'] || h['x-vercel-forwarded-for'] || h['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
}

function pickStore() {
  const e = env();
  if (e.redisUrl && e.redisToken) return redisStore(e);
  if (e.blobToken) return blobStore(e);
  return null;
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') return send(res, 204, null);
  const store = pickStore();
  if (!store) {
    return send(res, 503, { error: 'Leaderboard storage is not configured (connect a Vercel Blob store or Upstash Redis).' });
  }
  try {
    if (req.method === 'GET') {
      // Short CDN cache: the board barely changes second to second, and it saves storage calls.
      return send(res, 200, await store.top(), 'public, max-age=0, s-maxage=10, stale-while-revalidate=30');
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });

    let body;
    try { body = await readBody(req); } catch (err) { return send(res, err.status || 400, { error: err.status ? err.message : 'Invalid JSON' }); }
    const { entry, error } = validate(body);
    if (error) return send(res, 400, { error });

    if (!(await store.allow(clientIp(req)))) return send(res, 429, { error: 'Slow down — one round at a time!' });

    const rec = { id: crypto.randomBytes(6).toString('hex'), ...entry, date: Date.now() };
    const out = await store.add(rec);
    return send(res, 201, { id: rec.id, ...out });
  } catch (err) {
    console.error(err);
    return send(res, 502, { error: 'Leaderboard storage error' });
  }
};

module.exports._internal = { blobPath, fromPath };
