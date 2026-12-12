// Turns an api-core route into a Vercel serverless function.
'use strict';

const { createApi } = require('./api-core');
const { fromEnv } = require('./stores');

let cached = null; // { api } per function instance

function send(res, status, body, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache || 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.end(status === 204 ? '' : JSON.stringify(body));
}

async function readBody(req, limit) {
  if (req.body !== undefined) {
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (raw.length > limit) throw Object.assign(new Error('Body too large'), { status: 413 });
    return typeof req.body === 'string' ? JSON.parse(req.body || 'null') : req.body;
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
}

function clientIp(req) {
  const h = req.headers;
  return String(h['x-real-ip'] || h['x-vercel-forwarded-for'] || h['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
}

/** route: 'scores' | 'account' */
function handler(route, limit) {
  return async function (req, res) {
    if (req.method === 'OPTIONS') return send(res, 204, null);
    if (!cached) {
      const env = fromEnv();
      if (!env) return send(res, 503, { error: 'Storage is not configured (connect a Vercel Blob store or Upstash Redis).' });
      cached = { api: createApi(env.store, { secret: env.secret }) };
    }
    try {
      let body = null;
      if (req.method === 'POST') {
        try { body = await readBody(req, limit); } catch (err) { return send(res, err.status || 400, { error: err.status ? err.message : 'Invalid JSON' }); }
      }
      const r = await cached.api[route](req.method, body, req.headers, clientIp(req));
      return send(res, r.status, r.body, r.cache);
    } catch (err) {
      console.error(err);
      return send(res, 502, { error: 'Storage error' });
    }
  };
}

handler._reset = () => { cached = null; };
module.exports = { handler, send };
