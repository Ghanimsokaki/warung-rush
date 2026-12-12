// Where accounts and leaderboard entries are kept. All stores have the same shape:
//   getUser(key) -> record | null      putUser(key, record)
//   board()      -> entries, best first putScore(entry, previousEntryOfThatAccount | null)
//   removeScore(uid)                   take one account's entry off the board (admin)
//   listUsers()  -> every account record (admin analytics; capped)
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { rankSort, KEEP } = require('./scores-core');

const MAX_LIST = 3000; // accounts read for admin analytics
const realUser = (u) => u && typeof u.key === 'string' && !u.key.startsWith('#');
const hexKey = (key) => Buffer.from(key, 'utf8').toString('hex').slice(0, 120);

// ------------------------------------------------------------------ JSON file (self-hosted server.js)
function fileStore(file) {
  let data = { scores: [], users: {} };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    data = { scores: Array.isArray(raw.scores) ? raw.scores.filter((s) => s.uid) : [], users: raw.users || {} };
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('Could not read', file, '-', err.message);
  }
  let writing = Promise.resolve();
  function save() {
    const snapshot = JSON.stringify(data);
    writing = writing.then(async () => {
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      const tmp = file + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(tmp, snapshot);
      await fs.promises.rename(tmp, file);
    }).catch((err) => console.error('Saving data failed:', err.message));
    return writing;
  }
  return {
    name: 'file',
    async getUser(key) { return data.users[key] ? JSON.parse(JSON.stringify(data.users[key])) : null; },
    async putUser(key, rec) { data.users[key] = rec; await save(); },
    async board() { return data.scores.slice(); },
    async putScore(rec, prev) {
      data.scores = data.scores.filter((s) => s.uid !== rec.uid && (!prev || s.id !== prev.id));
      data.scores.push(rec);
      data.scores.sort(rankSort);
      data.scores = data.scores.slice(0, KEEP);
      await save();
    },
    async removeScore(uid) {
      data.scores = data.scores.filter((s) => s.uid !== uid);
      await save();
    },
    async listUsers() {
      return Object.values(data.users).filter(realUser).slice(0, MAX_LIST).map((u) => JSON.parse(JSON.stringify(u)));
    },
  };
}

// ------------------------------------------------------------------ Upstash Redis (REST)
function redisStore({ redisUrl, redisToken, key }) {
  async function redis(commands) {
    const res = await fetch(redisUrl.replace(/\/$/, '') + '/pipeline', {
      method: 'POST',
      headers: { Authorization: `Bearer ${redisToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
    });
    if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
    return (await res.json()).map((r) => {
      if (r.error) throw new Error(r.error);
      return r.result;
    });
  }
  const B = `${key}:board`;
  const D = `${key}:board:data`;
  const U = (k) => `${key}:user:${hexKey(k)}`;
  const zscore = (e) => e.served * 1e6 + Math.min(e.coins, 999_999);
  return {
    name: 'redis',
    async getUser(k) {
      const [v] = await redis([['GET', U(k)]]);
      return v ? JSON.parse(v) : null;
    },
    async putUser(k, rec) { await redis([['SET', U(k), JSON.stringify(rec)]]); },
    async board() {
      const [uids] = await redis([['ZREVRANGE', B, 0, KEEP - 1]]);
      if (!uids || !uids.length) return [];
      const [vals] = await redis([['HMGET', D, ...uids]]);
      return vals.map((v) => { try { return JSON.parse(v); } catch (_) { return null; } }).filter(Boolean).sort(rankSort);
    },
    async putScore(rec) {
      await redis([
        ['HSET', D, rec.uid, JSON.stringify(rec)],
        ['ZADD', B, zscore(rec), rec.uid],
        ['ZREMRANGEBYRANK', B, 0, -(KEEP + 1)],
      ]);
    },
    async removeScore(uid) {
      await redis([['ZREM', B, uid], ['HDEL', D, uid]]);
    },
    async listUsers() {
      const keys = [];
      let cursor = '0';
      do {
        const [[next, found]] = await redis([['SCAN', cursor, 'MATCH', `${key}:user:*`, 'COUNT', 500]]);
        cursor = String(next);
        keys.push(...found);
      } while (cursor !== '0' && keys.length < MAX_LIST);
      const users = [];
      for (let i = 0; i < Math.min(keys.length, MAX_LIST); i += 100) {
        const [vals] = await redis([['MGET', ...keys.slice(i, i + 100)]]);
        for (const v of vals) { try { const u = JSON.parse(v); if (realUser(u)) users.push(u); } catch (_) {} }
      }
      return users;
    },
  };
}

// ------------------------------------------------------------------ Vercel Blob
// Leaderboard entries: one blob each, the pathname holds the rank key and the entry,
// so one `list` reads the whole board. Accounts: a blob with a random suffix in the
// pathname, so its public URL can't be guessed; only the server (with the token)
// can list it.
const ROOT = 'warung-rush/';
const BOARD = ROOT + 'board/';
const USERS = ROOT + 'users/';
const pad = (n, w) => String(Math.max(0, n)).padStart(w, '0');

function boardPath(rec) {
  const json = Buffer.from(JSON.stringify(rec), 'utf8').toString('base64url');
  return `${BOARD}${pad(999 - rec.served, 3)}-${pad(9_999_999 - Math.min(rec.coins, 9_999_999), 7)}-${pad(rec.date, 13)}-${json}.json`;
}

function fromBoardPath(pathname) {
  if (!pathname.startsWith(BOARD) || !pathname.endsWith('.json')) return null;
  const parts = pathname.slice(BOARD.length, -5).split('-');
  if (parts.length < 4) return null;
  try {
    const rec = JSON.parse(Buffer.from(parts.slice(3).join('-'), 'base64url').toString('utf8'));
    return rec && typeof rec.served === 'number' && rec.uid ? rec : null;
  } catch (_) {
    return null;
  }
}

function blobStore({ blobToken }, blobLib) {
  const blob = blobLib || require('@vercel/blob');
  const opts = { token: blobToken };
  let cache = null; // { at, list: [{ rec, url }] }

  async function readBoard() {
    const items = [];
    let cursor;
    for (let page = 0; page < 5; page++) {
      const r = await blob.list({ ...opts, prefix: BOARD, limit: 1000, cursor });
      for (const b of r.blobs) {
        const rec = fromBoardPath(b.pathname);
        if (rec) items.push({ rec, url: b.url });
      }
      if (!r.hasMore) break;
      cursor = r.cursor;
    }
    // If an older entry of the same account is still listed (cleanup failed), show only one.
    items.sort((a, b) => rankSort(a.rec, b.rec));
    const seen = new Set();
    const list = items.filter((it) => !seen.has(it.rec.uid) && seen.add(it.rec.uid));
    cache = { at: Date.now(), list };
    return list;
  }

  async function userBlobs(key) {
    const r = await blob.list({ ...opts, prefix: `${USERS}${hexKey(key)}/`, limit: 100 });
    return r.blobs.slice().sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
  }

  return {
    name: 'blob',
    async getUser(key) {
      const [newest] = await userBlobs(key);
      if (!newest) return null;
      const res = await fetch(newest.url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Blob read ${res.status}`);
      return res.json();
    },
    async putUser(key, rec) {
      const old = await userBlobs(key);
      const put = await blob.put(`${USERS}${hexKey(key)}/u-${crypto.randomBytes(16).toString('hex')}.json`, JSON.stringify(rec), {
        ...opts,
        access: 'public',
        addRandomSuffix: true,
        contentType: 'application/json',
        cacheControlMaxAge: 60,
      });
      const stale = old.map((b) => b.url).filter((u) => u !== put.url);
      if (stale.length) await blob.del(stale, opts).catch((e) => console.warn('old save cleanup failed', e.message));
    },
    async board() {
      const list = cache && Date.now() - cache.at < 10_000 ? cache.list : await readBoard();
      return list.map((x) => x.rec);
    },
    async putScore(rec) {
      const put = await blob.put(boardPath(rec), JSON.stringify(rec), {
        ...opts,
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json',
      });
      // Every other blob of this account goes, plus anything past the top KEEP.
      const items = [];
      let cursor;
      for (let page = 0; page < 5; page++) {
        const r = await blob.list({ ...opts, prefix: BOARD, limit: 1000, cursor });
        for (const b of r.blobs) { const x = fromBoardPath(b.pathname); if (x) items.push({ rec: x, url: b.url }); }
        if (!r.hasMore) break;
        cursor = r.cursor;
      }
      const gone = items.filter((x) => x.rec.uid === rec.uid && x.url !== put.url).map((x) => x.url);
      let list = items.filter((x) => x.rec.uid !== rec.uid);
      list.push({ rec, url: put.url }); // the listing can lag a moment behind the upload
      list.sort((a, b) => rankSort(a.rec, b.rec));
      const extra = list.slice(KEEP).map((x) => x.url);
      list = list.slice(0, KEEP);
      cache = { at: Date.now(), list };
      const del = [...new Set([...gone, ...extra])];
      if (del.length) await blob.del(del, opts).catch((e) => console.warn('board cleanup failed', e.message));
    },
    async removeScore(uid) {
      const urls = [];
      let cursor;
      for (let page = 0; page < 5; page++) {
        const r = await blob.list({ ...opts, prefix: BOARD, limit: 1000, cursor });
        for (const b of r.blobs) { const x = fromBoardPath(b.pathname); if (x && x.uid === uid) urls.push(b.url); }
        if (!r.hasMore) break;
        cursor = r.cursor;
      }
      if (urls.length) await blob.del(urls, opts);
      if (cache) cache = { at: Date.now(), list: cache.list.filter((x) => x.rec.uid !== uid) };
    },
    async listUsers() {
      const newest = new Map(); // account folder -> newest blob
      let cursor;
      for (let page = 0; page < 10; page++) {
        const r = await blob.list({ ...opts, prefix: USERS, limit: 1000, cursor });
        for (const b of r.blobs) {
          const dir = b.pathname.slice(USERS.length).split('/')[0];
          const cur = newest.get(dir);
          if (!cur || new Date(b.uploadedAt) > new Date(cur.uploadedAt)) newest.set(dir, b);
        }
        if (!r.hasMore || newest.size >= MAX_LIST) break;
        cursor = r.cursor;
      }
      const list = [...newest.values()].slice(0, MAX_LIST);
      const users = [];
      for (let i = 0; i < list.length; i += 10) {
        const got = await Promise.all(list.slice(i, i + 10).map((b) => fetch(b.url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
        users.push(...got.filter(realUser));
      }
      return users;
    },
  };
}

// ------------------------------------------------------------------ pick one
function envConfig(env = process.env) {
  return {
    redisUrl: env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL,
    redisToken: env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN,
    blobToken: env.BLOB_READ_WRITE_TOKEN,
    key: env.LEADERBOARD_KEY || 'warung-rush',
    authSecret: env.AUTH_SECRET,
  };
}

/** Store + signing secret from the environment (Vercel). null when nothing is configured. */
function fromEnv(env = process.env) {
  const e = envConfig(env);
  let store = null;
  if (e.redisUrl && e.redisToken) store = redisStore(e);
  else if (e.blobToken) store = blobStore(e);
  if (!store) return null;
  // Sign login tokens with AUTH_SECRET, or a key derived from the storage token
  // (already a server-only secret), so no extra setup is needed.
  const base = e.authSecret || e.redisToken || e.blobToken;
  const secret = crypto.createHash('sha256').update('warung-rush-auth:' + base).digest();
  return { store, secret };
}

module.exports = { fileStore, redisStore, blobStore, fromEnv, envConfig, _internal: { boardPath, fromBoardPath, hexKey } };
