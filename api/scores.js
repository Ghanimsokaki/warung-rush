// Vercel serverless function: the public leaderboard.
//   GET  /api/scores  -> { scores: [...top 50] }
//   POST /api/scores  -> { id, rank, total, scores }
//
// Storage: Upstash Redis over its REST API (no npm packages needed). Add the
// "Upstash for Redis" integration from the Vercel Marketplace and it sets
// KV_REST_API_URL / KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / _TOKEN).
'use strict';

const crypto = require('crypto');
const { validate, KEEP, SHOW, POST_COOLDOWN_MS } = require('../lib/scores-core');

const KEY = process.env.LEADERBOARD_KEY || 'warung-rush:scores';
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

// Sorted-set score: served first, then coins (coins < 1e6 so they never overflow into served).
const zscore = (e) => e.served * 1e6 + Math.min(e.coins, 999_999);

async function redis(commands) {
  const res = await fetch(REDIS_URL.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
  const out = await res.json();
  return out.map((r) => {
    if (r.error) throw new Error(r.error);
    return r.result;
  });
}

const parse = (members) => (members || []).map((m) => { try { return JSON.parse(m); } catch (_) { return null; } }).filter(Boolean);

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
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

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') return send(res, 204, null);
  if (!REDIS_URL || !REDIS_TOKEN) {
    return send(res, 503, { error: 'Leaderboard storage is not configured (add Upstash Redis in Vercel).' });
  }
  try {
    if (req.method === 'GET') {
      const [members, total] = await redis([['ZREVRANGE', KEY, 0, SHOW - 1], ['ZCARD', KEY]]);
      return send(res, 200, { scores: parse(members), total });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });

    let body;
    try { body = await readBody(req); } catch (err) { return send(res, err.status || 400, { error: err.status ? err.message : 'Invalid JSON' }); }
    const { entry, error } = validate(body);
    if (error) return send(res, 400, { error });

    const [allowed] = await redis([['SET', `${KEY}:rl:${clientIp(req)}`, '1', 'PX', POST_COOLDOWN_MS, 'NX']]);
    if (allowed !== 'OK') return send(res, 429, { error: 'Slow down — one round at a time!' });

    const rec = { id: crypto.randomUUID(), ...entry, date: Date.now() };
    const member = JSON.stringify(rec);
    const [, rank, , members, total] = await redis([
      ['ZADD', KEY, zscore(rec), member],
      ['ZREVRANK', KEY, member],
      ['ZREMRANGEBYRANK', KEY, 0, -(KEEP + 1)],
      ['ZREVRANGE', KEY, 0, SHOW - 1],
      ['ZCARD', KEY],
    ]);
    return send(res, 201, { id: rec.id, rank: rank != null && rank < KEEP ? rank + 1 : null, total, scores: parse(members) });
  } catch (err) {
    console.error(err);
    return send(res, 502, { error: 'Leaderboard storage error' });
  }
};
